import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { createEnvelope, generateKeypair } from '../src/identity.js';
import { enrollAgent, signAs } from '../src/keystore.js';
import { registerOwner, setAgentStatus } from '../src/registry.js';
import { submit } from '../src/network.js';
import { listEvents } from '../src/audit.js';

let db, lead, grader, intruder;

beforeEach(() => {
  db = openDb(':memory:');
  registerOwner(db, { id: 'school', name: 'Test School' });
  registerOwner(db, { id: 'shady', name: 'Shady Co' });
  lead = enrollAgent(db, {
    name: 'Orion',
    ownerId: 'school',
    capabilities: { coordination: 0.9 },
    scopes: ['task:delegate'],
  });
  grader = enrollAgent(db, {
    name: 'Quill',
    ownerId: 'school',
    capabilities: { grading: 0.9 },
    scopes: ['task:work'],
  });
  intruder = enrollAgent(db, {
    name: 'Mallory',
    ownerId: 'shady',
    capabilities: { grading: 0.5 },
    scopes: ['task:work'],
  });
});

function offer(overrides = {}) {
  return signAs(db, lead.id, { to: grader.id, type: 'task.offer', payload: { job: 'grade quiz' }, ...overrides });
}

function lastEvent() {
  return listEvents(db).at(-1);
}

test('a properly signed, in-scope message is accepted and audited', () => {
  const result = submit(db, offer());
  assert.equal(result.ok, true);
  assert.equal(lastEvent().type, 'gate.accepted');
  assert.equal(lastEvent().actor, lead.id);
});

test('impersonation by a registered agent is rejected and the real signer is named', () => {
  // Mallory writes Orion's id in the "from" field, but can only sign with her own key.
  const forged = signAs(db, intruder.id, { from: lead.id, to: grader.id, type: 'task.offer' });
  const result = submit(db, forged);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad_signature');
  assert.equal(result.detail.claimedSender, lead.id);
  assert.equal(result.detail.signedBy, intruder.id);
  assert.match(lastEvent().reasoning, /Mallory is impersonating Orion/);
});

test('impersonation with an unregistered key is rejected but cannot be attributed', () => {
  const stranger = generateKeypair();
  const forged = createEnvelope({ from: lead.id, to: grader.id, type: 'task.offer' }, stranger.privateKey);
  const result = submit(db, forged);
  assert.equal(result.reason, 'bad_signature');
  assert.equal(result.detail.signedBy, null);
});

test('a message altered after signing is rejected', () => {
  const tampered = { ...offer(), payload: { job: 'leak the answer key' } };
  assert.equal(submit(db, tampered).reason, 'bad_signature');
});

test('replaying a genuine message is rejected the second time', () => {
  const genuine = offer();
  assert.equal(submit(db, genuine).ok, true);
  assert.equal(submit(db, genuine).reason, 'replay');
});

test('a message outside the freshness window is rejected', () => {
  const old = offer({ ts: Date.now() - config.gate.maxClockSkewMs - 1000 });
  assert.equal(submit(db, old).reason, 'stale');
});

test('kill switch: a paused or killed agent cannot act, and can after reactivation', () => {
  setAgentStatus(db, lead.id, 'paused', 'test');
  assert.equal(submit(db, offer()).reason, 'sender_paused');

  setAgentStatus(db, lead.id, 'killed', 'test');
  assert.equal(submit(db, offer()).reason, 'sender_killed');

  setAgentStatus(db, lead.id, 'active', 'test');
  assert.equal(submit(db, offer()).ok, true);
});

test('an agent without the required scope is refused', () => {
  // Quill holds task:work, not task:delegate, so it may not offer tasks.
  const result = submit(db, signAs(db, grader.id, { to: lead.id, type: 'task.offer' }));
  assert.equal(result.reason, 'scope_denied');
  assert.equal(result.detail.requiredScope, 'task:delegate');
});

test('unknown senders, actions, and recipients are refused', () => {
  const stranger = generateKeypair();
  const unknownSender = createEnvelope({ from: 'agt_0000000000000000', type: 'task.offer' }, stranger.privateKey);
  assert.equal(submit(db, unknownSender).reason, 'unknown_sender');

  assert.equal(submit(db, offer({ type: 'bank.transfer' })).reason, 'unknown_action');
  assert.equal(submit(db, offer({ to: 'agt_ffffffffffffffff' })).reason, 'unknown_recipient');
});

test('a message to a paused recipient is refused', () => {
  setAgentStatus(db, grader.id, 'paused', 'test');
  assert.equal(submit(db, offer()).reason, 'recipient_unavailable');
});

test('malformed input is rejected without crashing the gate', () => {
  for (const junk of [null, 'hello', {}, { from: lead.id }]) {
    assert.equal(submit(db, junk).reason, 'malformed');
  }
});

test('every rejection is written to the audit trail with its reason', () => {
  submit(db, offer({ type: 'bank.transfer' }));
  const event = lastEvent();
  assert.equal(event.type, 'gate.rejected');
  assert.equal(event.detail.reason, 'unknown_action');
  assert.ok(event.reasoning.length > 0);
});
