import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { listEvents, record, verifyChain } from '../src/audit.js';
import { openDb } from '../src/db.js';

let db;

beforeEach(() => {
  db = openDb(':memory:');
  for (let i = 1; i <= 5; i++) record(db, { type: 'test', reasoning: `event ${i}`, envelope: { i } });
});

test('an untouched log verifies', () => {
  assert.deepEqual(verifyChain(db), { ok: true, count: 5 });
  assert.deepEqual(verifyChain(openDb(':memory:')), { ok: true, count: 0 });
});

test('changing any part of an event is detected at that event', () => {
  const edits = ["reasoning = 'nothing happened'", "actor = 'agt_someone'", 'ts = ts + 1', "envelope = '{}'", 'cause = 1'];
  for (const edit of edits) {
    db.exec('SAVEPOINT clean');
    db.exec(`UPDATE events SET ${edit} WHERE seq = 3`);
    const { ok, brokenAt } = verifyChain(db);
    assert.deepEqual({ ok, brokenAt }, { ok: false, brokenAt: 3 }, edit);
    db.exec('ROLLBACK TO clean');
  }
});

test('removing an event from the start or middle is detected', () => {
  db.exec('SAVEPOINT clean');
  db.exec('DELETE FROM events WHERE seq = 1');
  assert.equal(verifyChain(db).brokenAt, 2);
  db.exec('ROLLBACK TO clean');
  db.exec('DELETE FROM events WHERE seq = 3');
  assert.equal(verifyChain(db).brokenAt, 4);
});

test('removing the newest events is invisible to the chain, but not to a witness', () => {
  const { seq, hash } = listEvents(db).at(-1);
  db.exec('DELETE FROM events WHERE seq >= 4');
  assert.equal(verifyChain(db).ok, true);
  assert.equal(verifyChain(db, { seq, hash }).ok, false);

  record(db, { type: 'test', reasoning: 'a replacement' });
  record(db, { type: 'test', reasoning: 'and another' });
  assert.equal(verifyChain(db).ok, true);
  assert.equal(verifyChain(db, { seq, hash }).ok, false);
});
