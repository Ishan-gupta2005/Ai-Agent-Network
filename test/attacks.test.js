import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { runAttack } from '../src/attacks/index.js';
import { listEvents, subscribe } from '../src/audit.js';
import { config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { inspectMessage } from '../src/inspector.js';
import { listAgents, setAgentStatus } from '../src/registry.js';
import { seedNetwork } from '../src/seed.js';
import { runQuizReport } from '../src/tasks/quizReport.js';

const FAST = { delays: { stepMs: 0, workMs: 0 } };
let db;

beforeEach(() => {
  db = openDb(':memory:');
  seedNetwork(db);
});

const attack = (name) => runAttack(db, name, FAST);
const rowFor = (report, name) => report.reputation.find((row) => row.name === name);

/** Run `body` with one config value changed, then put it back. */
async function withConfig(section, key, value, body) {
  const original = section[key];
  section[key] = value;
  try {
    return await body();
  } finally {
    section[key] = original;
  }
}

test('impersonation: all three forgeries are stopped, and only the known forger pays', async () => {
  const report = await attack('impersonation');
  assert.deepEqual(report.steps.map((step) => step.outcome), ['stopped', 'stopped', 'stopped']);
  assert.deepEqual([rowFor(report, 'Mallory').before, rowFor(report, 'Mallory').after], [40, 11.8]);
  assert.equal(rowFor(report, 'Unknown key').after, null);
  assert.equal(rowFor(report, 'Orion').after, rowFor(report, 'Orion').before);
});

test('fake reviews: neither bare reviews nor staged jobs move the score', async () => {
  const report = await attack('fake-reviews');
  assert.equal(report.defended, true);
  assert.equal(rowFor(report, 'Vex').after, 40);
});

test('bad work: the cheat is hired, caught, and replaced', async () => {
  const report = await attack('bad-work');
  assert.deepEqual(report.steps.map((step) => step.outcome), ['setup', 'stopped', 'stopped']);
  assert.ok(rowFor(report, 'Slick').after < rowFor(report, 'Slick').before - 10);
  assert.ok(rowFor(report, 'Quill').after > rowFor(report, 'Quill').before);
});

test('report cards are honest: weaken a defense and the attack is reported as getting through', async () => {
  const reviews = await withConfig(config.trust, 'credibilityFloor', 0, () => attack('fake-reviews'));
  assert.equal(reviews.defended, false);

  const work = await withConfig(config.verification, 'passQuality', 0, () => attack('bad-work'));
  assert.equal(work.defended, false);
  assert.equal(work.steps.at(-1).outcome, 'through');
});

test('every attack can be repeated on the same network', async () => {
  for (const name of ['impersonation', 'fake-reviews', 'bad-work']) {
    assert.equal((await attack(name)).defended, true);
    assert.equal((await attack(name)).defended, true);
  }
});

test('after a human kills an attacker, the next attempt needs a new identity', async () => {
  await attack('impersonation');
  const mallory = listAgents(db).find((agent) => agent.name === 'Mallory');
  setAgentStatus(db, mallory.id, 'killed', 'test');
  const report = await attack('impersonation');
  assert.equal(report.reputation[0].name, 'Mallory 2');
});

test('stopping the cheat mid-job counts as stopped, not as bad work', async () => {
  const stop = subscribe((event) => {
    if (event.type !== 'contract.accepted') return;
    stop();
    setAgentStatus(db, event.actor, 'paused', 'test');
  });
  const report = await attack('bad-work');
  assert.equal(report.defended, true);
  assert.equal(rowFor(report, 'Slick').after, rowFor(report, 'Slick').before);
});

test('inspector: every accepted message re-verifies, and consequences point to their message', async () => {
  await runQuizReport(db, FAST);
  const events = listEvents(db);
  const accepted = events.filter((event) => event.type === 'gate.accepted');
  assert.ok(accepted.length > 10);
  for (const { seq } of accepted) assert.equal(inspectMessage(db, seq).signatureValid, true);

  const hired = events.find((event) => event.type === 'contract.accepted');
  assert.equal(inspectMessage(db, hired.envelopeSeq).envelope.type, 'task.accept');
});

test('inspector: a throwaway key is shown as unknown', async () => {
  const report = await attack('impersonation');
  const { signatureValid, claimedSender, actualSigner } = inspectMessage(db, report.steps[1].seq);
  assert.equal(signatureValid, false);
  assert.equal(claimedSender.name, 'Orion');
  assert.equal(actualSigner, null);
});
