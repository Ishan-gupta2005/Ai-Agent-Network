import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalize,
  createEnvelope,
  fingerprint,
  generateKeypair,
  verifyEnvelope,
} from '../src/identity.js';

const alice = generateKeypair();
const bob = generateKeypair();

function envelopeFrom(keys, payload = { hello: 'world' }) {
  return createEnvelope({ from: fingerprint(keys.publicKey), type: 'task.offer', payload }, keys.privateKey);
}

test('a signed envelope verifies against the signer\'s public key', () => {
  assert.equal(verifyEnvelope(envelopeFrom(alice), alice.publicKey), true);
});

test('an envelope does not verify against someone else\'s key', () => {
  assert.equal(verifyEnvelope(envelopeFrom(alice), bob.publicKey), false);
});

test('changing any signed field after signing breaks the signature', () => {
  const original = envelopeFrom(alice, { score: 10 });
  const tampered = [
    { ...original, payload: { score: 99 } },
    { ...original, from: fingerprint(bob.publicKey) },
    { ...original, to: 'agt_someone_else' },
    { ...original, type: 'review.post' },
    { ...original, nonce: 'another-nonce' },
    { ...original, ts: original.ts + 1 },
  ];
  for (const envelope of tampered) {
    assert.equal(verifyEnvelope(envelope, alice.publicKey), false);
  }
});

test('a garbage signature is rejected rather than throwing', () => {
  const envelope = { ...envelopeFrom(alice), sig: 'not-a-signature' };
  assert.equal(verifyEnvelope(envelope, alice.publicKey), false);
});

test('fingerprints are stable per key and different across keys', () => {
  assert.equal(fingerprint(alice.publicKey), fingerprint(alice.publicKey));
  assert.notEqual(fingerprint(alice.publicKey), fingerprint(bob.publicKey));
  assert.match(fingerprint(alice.publicKey), /^agt_[0-9a-f]{16}$/);
});

test('canonical JSON ignores key order, including in nested objects', () => {
  const a = { x: 1, y: { p: [1, 2], q: null } };
  const b = { y: { q: null, p: [1, 2] }, x: 1 };
  assert.equal(canonicalize(a), canonicalize(b));
});
