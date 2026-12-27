import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import express from 'express';
import { config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { createApi } from '../src/routes/api.js';
import { seedNetwork } from '../src/seed.js';

// Long enough for the test to press Pause while a worker is busy.
config.task.delays = { stepMs: 5, workMs: 300 };

let server, base, agents;

before(async () => {
  const db = openDb(':memory:');
  agents = Object.fromEntries(seedNetwork(db).map((agent) => [agent.name, agent]));
  const app = express().use('/api', createApi(db));
  await new Promise((ready) => (server = app.listen(0, '127.0.0.1', ready)));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

const get = async (path) => (await fetch(base + path)).json();
const post = (path, body = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function waitForTask(isReady) {
  for (let i = 0; i < 600; i++) {
    const { task } = await get('/state');
    if (task && isReady(task)) return task;
    await sleep(5);
  }
  assert.fail('the task never reached the expected state');
}
const finished = (task) => task.status !== 'running';

test('pausing the grader through the API mid-run leads to a report by its replacement', async () => {
  assert.equal((await post('/tasks/quiz-report')).status, 202);
  assert.equal((await post('/tasks/quiz-report')).status, 409, 'only one task at a time');

  await waitForTask((task) => task.contracts.at(-1)?.status === 'accepted');
  await post(`/agents/${agents.Quill.id}/status`, { status: 'paused' });

  const task = await waitForTask(finished);
  assert.equal(task.status, 'completed');
  assert.equal(task.report.team.grader, 'Tally');
  assert.deepEqual(task.contracts.map((c) => c.status), ['cancelled', 'completed', 'completed']);

  const events = await get('/events');
  assert.ok(events.some((e) => e.type === 'gate.rejected' && e.actor === agents.Quill.id));
  assert.ok(events.some((e) => e.type === 'contract.offered' && e.detail.reassigned));
});

test('a global halt refuses new tasks until the network is resumed', async () => {
  await post('/network/halt', { halted: true });
  assert.equal((await get('/state')).halted, true);
  assert.equal((await post('/tasks/quiz-report')).status, 409);
  await post('/network/halt', { halted: false });
  assert.equal((await get('/state')).halted, false);
});

test('an attack runs through the API, and its messages can be inspected', async () => {
  assert.equal((await post('/attacks/impersonation')).status, 202);
  const events = await get('/events');
  const { report } = events.findLast((event) => event.type === 'attack.finished').detail;
  assert.equal(report.defended, true);

  const message = await get(`/events/${report.steps[0].seq}/envelope`);
  assert.equal(message.signatureValid, false);
  assert.equal(message.claimedSender.name, 'Orion');
  assert.equal(message.actualSigner.name, 'Mallory');
  assert.equal(JSON.stringify(message).includes('PRIVATE KEY'), false);

  assert.equal((await post('/attacks/toString')).status, 404);
  assert.equal((await fetch(`${base}/events/1/envelope`)).status, 404, 'registrations carry no message');
});

test('kill is permanent through the API too', async () => {
  const status = (value) => post(`/agents/${agents.Rook.id}/status`, { status: value });
  assert.equal((await status('killed')).status, 200);
  assert.equal((await status('active')).status, 409);
  assert.equal((await get(`/agents/${agents.Rook.id}`)).status, 'killed');
});

test('bad control requests are refused', async () => {
  assert.equal((await post('/agents/agt_nobody/status', { status: 'paused' })).status, 404);
  assert.equal((await post(`/agents/${agents.Sage.id}/status`, { status: 'promoted' })).status, 400);
  assert.equal((await post('/network/halt', { halted: 'yes' })).status, 400);
  const formPost = await fetch(`${base}/network/halt`, { method: 'POST', body: '{"halted":true}' });
  assert.equal(formPost.status, 415, 'other websites must not be able to press the buttons');
});

test('the event stream replays only what a reconnecting browser missed, then stays live', async () => {
  const [seen, last] = (await get('/events')).slice(-2);
  const lastSeq = last.seq;
  const headers = { 'Last-Event-ID': `${seen.seq}.${seen.hash.slice(0, 12)}` };
  const response = await fetch(`${base}/events/stream`, { headers });
  await post(`/agents/${agents.Sage.id}/status`, { status: 'paused' });

  let text = '';
  for await (const chunk of response.body) {
    text += Buffer.from(chunk).toString();
    if (text.includes('Sage is now paused')) break;
  }
  assert.equal(text.includes('event: reset'), false);
  assert.deepEqual([...text.matchAll(/^id: (\d+)\./gm)].map((m) => Number(m[1])), [lastSeq, lastSeq + 1]);
});

test('reset stops a running task, restores the roster, and tells every open dashboard', async () => {
  const response = await fetch(`${base}/events/stream`);
  await post('/network/halt', { halted: false });
  assert.equal((await post('/tasks/quiz-report')).status, 202);
  assert.equal((await post('/reset')).status, 200);

  const state = await get('/state');
  assert.equal(state.task, null);
  assert.equal(state.halted, false);
  assert.deepEqual(state.gate, { accepted: 0, rejected: 0 });
  assert.equal(state.agents.length, 7);
  assert.equal(state.agents.find((agent) => agent.name === 'Rook').status, 'active', 'even a kill is undone');
  assert.equal((await get('/audit/verify')).ok, true);

  let text = '';
  for await (const chunk of response.body) {
    text += Buffer.from(chunk).toString();
    if (text.lastIndexOf('event: reset') > text.indexOf('task.started') && text.includes('task.started')) break;
  }
});

test('a dashboard that missed the reset is told to start over', async () => {
  const headers = { 'Last-Event-ID': '5.000000000000' }; // seq 5 exists, but with another hash
  const response = await fetch(`${base}/events/stream`, { headers });
  let text = '';
  for await (const chunk of response.body) {
    text += Buffer.from(chunk).toString();
    if (text.includes('id: 5.')) break;
  }
  assert.ok(text.indexOf('event: reset') < text.indexOf('id: 1.'));
});

test('verify checks the log against the last event the dashboard saw', async () => {
  const { seq, hash } = (await get('/events')).at(-1);
  assert.equal((await get(`/audit/verify?seq=${seq}&hash=${hash}`)).ok, true);
  assert.equal((await get(`/audit/verify?seq=${seq + 50}&hash=${hash}`)).ok, false);
});
