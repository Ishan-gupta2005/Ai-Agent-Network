import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { signAs } from '../src/keystore.js';
import { submit } from '../src/network.js';
import { listEvents, subscribe } from '../src/audit.js';
import { setAgentStatus, setNetworkHalted } from '../src/registry.js';
import { discover } from '../src/discovery.js';
import { getTrust } from '../src/trust.js';
import { seedNetwork } from '../src/seed.js';
import { gradeSheets } from '../src/agents/grader.js';
import { runQuizReport } from '../src/tasks/quizReport.js';

let db, agents;

beforeEach(() => {
  db = openDb(':memory:');
  agents = Object.fromEntries(seedNetwork(db).map((agent) => [agent.name, agent]));
});

const run = (options) => runQuizReport(db, { delays: { stepMs: 0, workMs: 0 }, ...options });
const send = (agent, type, payload, to = null) => submit(db, signAs(db, agent.id, { type, payload, to }));

/** Run `action` the first time an event of `type` by `agent` appears. */
async function during(type, agent, action, body) {
  const stop = subscribe((event) => {
    if (event.type === type && event.actor === agent.id) {
      stop();
      action();
    }
  });
  try {
    return await body();
  } finally {
    stop();
  }
}

function sloppyGrader(input) {
  const { output } = gradeSheets(input);
  for (const row of output.rows) {
    row.marks = row.marks.map(() => 1);
    row.total = row.marks.length;
  }
  return { output, reasoning: 'All done!' };
}

// ---- Discovery ----

test('discovery picks the best eligible agent and explains every rejection', () => {
  const ranked = discover(db, { requesterId: agents.Orion.id, capability: 'grading' });
  assert.deepEqual(ranked.filter((c) => c.eligible).map((c) => c.name), ['Quill', 'Tally']);
  const blockersOf = (name) => ranked.find((c) => c.name === name).blockers.join();
  assert.match(blockersOf('Pico'), /paused/);
  assert.match(blockersOf('Rook'), /quiz:read/);
});

test('skipping discovery does not skip its rules', () => {
  const offer = { capability: 'grading', input: {} };
  assert.equal(send(agents.Orion, 'task.offer', offer, agents.Rook.id).reason, 'worker_not_eligible');
});

// ---- The three-agent task ----

test('three agents complete the class report', async () => {
  const { status, report } = await run();
  assert.equal(status, 'completed');
  assert.deepEqual(report.team, { lead: 'Orion', grader: 'Quill', analyst: 'Lumen' });
  assert.equal(report.scores.length, 24, 'canary sheets must not reach the report');
  assert.equal(report.scores[0].studentId, 'S01');
  assert.ok(report.topics.some((topic) => topic.weak));
});

test('two fresh networks produce the same report and the same trust', async () => {
  const first = await run();
  const firstTrust = getTrust(db, agents.Quill.id);
  db = openDb(':memory:');
  agents = Object.fromEntries(seedNetwork(db).map((agent) => [agent.name, agent]));
  assert.deepEqual((await run()).report, first.report);
  assert.equal(getTrust(db, agents.Quill.id), firstTrust);
});

test('bad work is rejected, costs trust, and the next best partner finishes the task', async () => {
  const before = getTrust(db, agents.Quill.id);
  const { status, report } = await run({ overrides: { [agents.Quill.id]: sloppyGrader } });
  assert.equal(status, 'completed');
  assert.equal(report.team.grader, 'Tally');
  assert.ok(getTrust(db, agents.Quill.id) < before - 10);
});

test('the task fails cleanly when every grader returns bad work', async () => {
  const overrides = { [agents.Quill.id]: sloppyGrader, [agents.Tally.id]: sloppyGrader };
  const { status, report } = await run({ overrides });
  assert.equal(status, 'failed');
  assert.equal(report, null);
});

// ---- Kill switch mid-task ----

test('pausing the grader mid-task blocks its result and another agent takes over', async () => {
  const before = getTrust(db, agents.Quill.id);
  const pause = () => setAgentStatus(db, agents.Quill.id, 'paused', 'test');
  const { status, report } = await during('contract.accepted', agents.Quill, pause, run);

  assert.equal(status, 'completed');
  assert.equal(report.team.grader, 'Tally');
  const quillSubmitted = listEvents(db).some((e) => e.type === 'contract.submitted' && e.actor === agents.Quill.id);
  assert.equal(quillSubmitted, false);
  assert.equal(getTrust(db, agents.Quill.id), before, 'being paused is not misconduct');
});

test('a partner paused between discovery and the offer is skipped', async () => {
  const pause = () => setAgentStatus(db, agents.Quill.id, 'paused', 'test');
  const { report } = await during('discovery.ranked', agents.Orion, pause, run);
  assert.equal(report.team.grader, 'Tally');
});

test('killing the lead, or halting the network, halts the task', async () => {
  const kill = () => setAgentStatus(db, agents.Orion.id, 'killed', 'test');
  assert.equal((await during('contract.accepted', agents.Quill, kill, run)).status, 'halted');

  setAgentStatus(db, agents.Orion.id, 'active', 'test');
  const halt = () => setNetworkHalted(db, true, 'test');
  assert.equal((await during('contract.accepted', agents.Quill, halt, run)).status, 'halted');
});

// ---- Contract rules ----

function offerToQuill() {
  return send(agents.Orion, 'task.offer', { capability: 'grading', input: {} }, agents.Quill.id).result.id;
}

test('only the hired worker may accept and submit, and only in order', () => {
  const contractId = offerToQuill();
  assert.equal(send(agents.Tally, 'task.accept', { contractId }).reason, 'not_your_contract');
  assert.equal(send(agents.Quill, 'task.result', { contractId, output: {} }).reason, 'wrong_contract_state');
  assert.equal(send(agents.Quill, 'task.accept', { contractId }).ok, true);
  assert.equal(send(agents.Quill, 'task.accept', { contractId }).reason, 'wrong_contract_state');
});

test('reviews need a completed contract between the two agents, once each', () => {
  const review = (agent, contractId) => send(agent, 'review.post', { contractId, rating: 5 });
  assert.equal(review(agents.Tally, 'con_invented').reason, 'no_contract');

  const contractId = offerToQuill();
  assert.equal(review(agents.Orion, contractId).reason, 'wrong_contract_state');
  send(agents.Quill, 'task.accept', { contractId });
  send(agents.Quill, 'task.result', { contractId, output: {} });
  send(agents.Orion, 'task.verdict', { contractId, passed: true, quality: 1 });

  assert.equal(review(agents.Tally, contractId).reason, 'not_your_contract');
  assert.equal(review(agents.Orion, contractId).ok, true);
  assert.equal(review(agents.Orion, contractId).reason, 'already_reviewed');
});

test('a worker whose work was rejected cannot retaliate with a review', () => {
  const contractId = offerToQuill();
  send(agents.Quill, 'task.accept', { contractId });
  send(agents.Quill, 'task.result', { contractId, output: {} });
  send(agents.Orion, 'task.verdict', { contractId, passed: false, quality: 0 });
  assert.equal(send(agents.Quill, 'review.post', { contractId, rating: 1 }).reason, 'wrong_contract_state');
});
