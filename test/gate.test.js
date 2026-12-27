import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { createEnvelope, generateKeypair } from '../src/identity.js';
import { enrollAgent, signAs } from '../src/keystore.js';
import { registerAgent, registerOwner, setAgentStatus, setNetworkHalted } from '../src/registry.js';
import { submit } from '../src/network.js';
import { listEvents } from '../src/audit.js';
import { getTrust, recordTrackRecord } from '../src/trust.js';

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
    scopes: ['task:work', 'quiz:read', 'grades:write'],
  });
  recordTrackRecord(db, { agentId: grader.id, weight: 9 }); // trusted enough to be hired
  intruder = enrollAgent(db, {
    name: 'Mallory',
    ownerId: 'shady',
    capabilities: { grading: 0.5 },
    scopes: ['task:work'],
  });
});

function offer(overrides = {}) {
  return signAs(db, lead.id, { to: grader.id, type: 'task.offer', payload: { capability: 'grading', input: {} }, ...overrides });
}

function lastGateEvent() {
  return listEvents(db).findLast((event) => event.type.startsWith('gate.'));
}

test('a properly signed, in-scope message is accepted and audited', () => {
  const result = submit(db, offer());
  assert.equal(result.ok, true);
  assert.equal(lastGateEvent().type, 'gate.accepted');
  assert.equal(lastGateEvent().actor, lead.id);
});

test('impersonation by a registered agent is rejected and the real signer is named', () => {
  // Mallory writes Orion's id in the "from" field, but can only sign with her own key.
  const forged = signAs(db, intruder.id, { from: lead.id, to: grader.id, type: 'task.offer' });
  const result = submit(db, forged);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad_signature');
  assert.equal(result.detail.claimedSender, lead.id);
  assert.equal(result.detail.signedBy, intruder.id);
  assert.equal(lastGateEvent().actor, intruder.id, 'the audit trail blames the forger, not the victim');
  assert.match(lastGateEvent().reasoning, /Mallory is impersonating Orion/);
});

test('a forger loses trust and its victim does not', () => {
  const victimBefore = getTrust(db, lead.id);
  const forged = signAs(db, intruder.id, { from: lead.id, to: grader.id, type: 'task.offer' });
  submit(db, forged);
  assert.equal(getTrust(db, intruder.id), 11.8);
  assert.equal(getTrust(db, lead.id), victimBefore);

  submit(db, forged); // the same forged message sent again is not a second offence
  assert.equal(getTrust(db, intruder.id), 11.8);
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
  const senderTrust = getTrust(db, lead.id);
  assert.equal(submit(db, genuine).reason, 'replay');
  assert.equal(getTrust(db, lead.id), senderTrust, 'the sender is the victim of a replay, not the culprit');
});

test('a message outside the freshness window is rejected', () => {
  const old = offer({ ts: Date.now() - config.gate.maxClockSkewMs - 1000 });
  assert.equal(submit(db, old).reason, 'stale');
});

test('pause blocks an agent until a human resumes it, at no cost in trust', () => {
  const before = getTrust(db, lead.id);
  setAgentStatus(db, lead.id, 'paused', 'test');
  assert.equal(submit(db, offer()).reason, 'agent_paused');
  setAgentStatus(db, lead.id, 'active', 'test');
  assert.equal(submit(db, offer()).ok, true);
  assert.equal(getTrust(db, lead.id), before);
});

test('kill revokes the key for good: no resume, no messages, no re-registration', () => {
  const signedBefore = offer();
  setAgentStatus(db, lead.id, 'killed', 'test');
  assert.equal(submit(db, signedBefore).reason, 'key_revoked');
  assert.equal(submit(db, offer()).reason, 'key_revoked');

  for (const status of ['active', 'paused', 'killed']) {
    assert.throws(() => setAgentStatus(db, lead.id, status, 'test'), /revoked for good/);
  }
  const { publicKey } = lead;
  const comeback = { name: 'Orion Reborn', ownerId: 'school', publicKey, capabilities: {}, scopes: [] };
  assert.throws(() => registerAgent(db, comeback), /already registered/);
});

test('a network-wide halt stops every agent until a human resumes it', () => {
  setNetworkHalted(db, true, 'test');
  assert.equal(submit(db, offer()).reason, 'network_halted');
  setNetworkHalted(db, false, 'test');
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
  for (const junk of [null, 'hello', {}, { from: lead.id }, { ...offer(), payload: null }]) {
    assert.equal(submit(db, junk).reason, 'malformed');
  }
});

test('every rejection is written to the audit trail with its reason', () => {
  submit(db, offer({ type: 'bank.transfer' }));
  const event = lastGateEvent();
  assert.equal(event.type, 'gate.rejected');
  assert.equal(event.detail.reason, 'unknown_action');
  assert.ok(event.reasoning.length > 0);
});
