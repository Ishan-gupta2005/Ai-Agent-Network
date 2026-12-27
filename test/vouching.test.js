import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { runAttack } from '../src/attacks/index.js';
import { openDb } from '../src/db.js';
import { discover } from '../src/discovery.js';
import { enrollAgent, signAs } from '../src/keystore.js';
import { submit } from '../src/network.js';
import { getTrust, recordStrike } from '../src/trust.js';
import { listVouches } from '../src/vouching.js';
import { seedNetwork } from '../src/seed.js';

const FAST = { delays: { stepMs: 0, workMs: 0 } };
let db, agents;

beforeEach(() => {
  db = openDb(':memory:');
  agents = Object.fromEntries(seedNetwork(db).map((agent) => [agent.name, agent]));
});

function newcomer(name, ownerId = 'insight') {
  return enrollAgent(db, {
    name,
    ownerId,
    capabilities: { grading: 0.5 },
    scopes: ['task:work', 'quiz:read', 'grades:write', 'vouch:give'],
  });
}
const vouch = (from, to) => submit(db, signAs(db, from.id, { to: to.id, type: 'vouch.give' }));

test('a vouch lifts a newcomer just over the line, and gives it the next job as a trial', () => {
  const nova = newcomer('Nova');
  assert.equal(getTrust(db, nova.id), 40);
  assert.equal(vouch(agents.Quill, nova).ok, true);

  const trust = getTrust(db, nova.id);
  assert.ok(trust >= 50 && trust < 60, `the boost is bounded, got ${trust}`);
  const [first] = discover(db, { requesterId: agents.Orion.id, capability: 'grading' });
  assert.deepEqual([first.name, first.trialVoucher], ['Nova', 'Quill']);
});

test('vouches are refused for low trust, same owner, an existing record, and too many at once', () => {
  const nova = newcomer('Nova');
  const refused = (from, to) => assert.equal(vouch(from, to).reason, 'vouch_refused');
  refused(agents.Sage, nova); // trust 66.7
  refused(agents.Quill, newcomer('Cousin', 'gradeworks')); // same owner
  refused(agents.Quill, agents.Tally); // not a newcomer

  recordStrike(db, { agentId: nova.id, reason: 'test', nonce: 'n1' });
  refused(agents.Quill, nova); // a vouch cannot wipe away misconduct

  assert.equal(vouch(agents.Quill, newcomer('One')).ok, true);
  assert.equal(vouch(agents.Quill, newcomer('Two')).ok, true);
  refused(agents.Quill, newcomer('Three'));
});

test('a vouched newcomer cannot vouch for others, so trust cannot be chained', () => {
  const nova = newcomer('Nova');
  vouch(agents.Quill, nova);
  assert.equal(vouch(nova, newcomer('Friend', 'brightpath')).reason, 'vouch_refused');
});

test('a security strike on the newcomer also costs the voucher', () => {
  const nova = newcomer('Nova');
  vouch(agents.Quill, nova);
  const before = getTrust(db, agents.Quill.id);
  recordStrike(db, { agentId: nova.id, reason: 'test', nonce: 'n1' });
  assert.ok(getTrust(db, agents.Quill.id) < before);
});

test('scenario: an honest newcomer earns its place and its voucher loses nothing', async () => {
  const report = await runAttack(db, 'vouch-honest', FAST);
  assert.equal(report.defended, true);
  const [nova, voucher] = report.reputation;
  assert.ok(nova.after > 60);
  assert.equal(voucher.after, voucher.before);
  assert.equal(listVouches(db)[0].status, 'proved itself');
});

test('scenario: a betrayal costs both the newcomer and the voucher', async () => {
  const report = await runAttack(db, 'vouch-betrayal', FAST);
  assert.equal(report.defended, true);
  const [dodge, voucher] = report.reputation;
  assert.ok(dodge.after < dodge.before);
  assert.ok(voucher.after < voucher.before);
  assert.equal(listVouches(db)[0].status, 'betrayed');
});

test('when nobody is trusted enough to vouch, the report says so', async () => {
  for (const { id } of Object.values(agents)) recordStrike(db, { agentId: id, reason: 'test', nonce: id });
  const report = await runAttack(db, 'vouch-betrayal', FAST);
  assert.equal(report.defended, false);
  assert.match(report.steps.at(-1).response, /Nobody qualifies/);
});
