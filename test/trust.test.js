import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { enrollAgent } from '../src/keystore.js';
import { registerOwner } from '../src/registry.js';
import {
  explain,
  getTrust,
  recordReview,
  recordStrike,
  recordTrackRecord,
  recordVerifiedWork,
} from '../src/trust.js';

const DAY_MS = 24 * 60 * 60 * 1000;
let db, judge, worker, sibling, newcomer;

function enroll(name, ownerId) {
  return enrollAgent(db, { name, ownerId, capabilities: {}, scopes: [] });
}

function work(requester, subject, { id = 'con_1', passed = true, quality = 1 } = {}) {
  const contract = { id, requesterId: requester.id, workerId: subject.id, capability: 'grading' };
  recordVerifiedWork(db, { contract, passed, quality });
}

beforeEach(() => {
  db = openDb(':memory:');
  for (const id of ['a', 'b', 'c']) registerOwner(db, { id, name: `Owner ${id}` });
  judge = enroll('Judge', 'a');
  worker = enroll('Worker', 'b');
  sibling = enroll('Sibling', 'b');
  newcomer = enroll('Newcomer', 'c');
  recordTrackRecord(db, { agentId: judge.id, weight: 12 }); // trust 82.4
  recordTrackRecord(db, { agentId: sibling.id, weight: 12 });
});

test('a newcomer starts at 40, and one security strike takes it to 11.8', () => {
  assert.equal(getTrust(db, worker.id), 40);
  recordStrike(db, { agentId: worker.id, reason: 'test', nonce: 'n1' });
  assert.equal(getTrust(db, worker.id), 11.8);
});

test('good work raises trust, and bad work costs more than good work earns', () => {
  work(judge, worker);
  const afterGood = getTrust(db, worker.id);
  assert.ok(afterGood > 40);
  work(judge, worker, { id: 'con_2', passed: false, quality: 0 });
  assert.ok(getTrust(db, worker.id) < 40);
});

test('rejected work never raises trust, even when most of it was right', () => {
  work(judge, worker, { passed: false, quality: 0.875 });
  assert.ok(getTrust(db, worker.id) < 40);
});

test('a newcomer\'s word counts for nothing, as a reviewer or as a requester', () => {
  recordReview(db, { reviewerId: newcomer.id, subjectId: worker.id, contractId: 'con_1', rating: 5 });
  work(newcomer, worker, { id: 'con_2' });
  assert.equal(getTrust(db, worker.id), 40);
});

test('agents with the same owner cannot raise each other, however trusted', () => {
  recordReview(db, { reviewerId: sibling.id, subjectId: worker.id, contractId: 'con_1', rating: 5 });
  work(sibling, worker, { id: 'con_2' });
  assert.equal(getTrust(db, worker.id), 40);
});

test('repeat reviews by the same reviewer count 1/k', () => {
  for (const contractId of ['con_1', 'con_2', 'con_3']) {
    recordReview(db, { reviewerId: judge.id, subjectId: worker.id, contractId, rating: 5 });
  }
  const [first, second, third] = explain(db, worker.id).items.map((item) => item.weight);
  assert.ok(Math.abs(second - first / 2) < 0.02);
  assert.ok(Math.abs(third - first / 3) < 0.02);
});

test('the same fact is never counted twice', () => {
  work(judge, worker);
  work(judge, worker);
  assert.equal(explain(db, worker.id).items.length, 1);
});

test('evidence loses half its weight after one half-life', () => {
  const later = Date.now() + 30 * DAY_MS;
  const [item] = explain(db, judge.id, later).items;
  assert.ok(Math.abs(item.decay - 0.5) < 0.001);
  assert.ok(getTrust(db, judge.id, later) < getTrust(db, judge.id));
});

test('explain() shows the prior, each item, and numbers that add up to the score', () => {
  work(judge, worker);
  recordStrike(db, { agentId: worker.id, reason: 'test', nonce: 'n1' });
  const { prior, items, totals, score } = explain(db, worker.id);

  assert.deepEqual(prior, { good: 2, total: 5, score: 40 });
  assert.deepEqual(items.map((item) => item.kind), ['verified_work', 'security_strike']);
  assert.equal(items[0].sourceName, 'Judge');
  assert.ok(items[0].effect > 0 && items[1].effect < 0);
  const recomputed = (100 * (prior.good + totals.good)) / (prior.total + totals.good + totals.bad);
  assert.ok(Math.abs(recomputed - score) < 0.1);
});
