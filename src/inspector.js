// Opens up the signed message behind an audit event, so a human can check the
// cryptography themselves. The signature is verified again here, not read from the log.

import { fingerprint } from './identity.js';
import { findSigner, getAgent } from './registry.js';

/** Returns the envelope and who really signed it, or null if the event has no message. */
export function inspectMessage(db, seq) {
  const row = db.prepare('SELECT type, reasoning, envelope FROM events WHERE seq = ?').get(seq);
  if (!row?.envelope) return null;

  const envelope = JSON.parse(row.envelope);
  const claimed = typeof envelope?.from === 'string' ? getAgent(db, envelope.from) : null;
  const signer = findSigner(db, envelope);
  return {
    seq,
    accepted: row.type === 'gate.accepted',
    reasoning: row.reasoning,
    envelope,
    claimedSender: claimed && identityOf(claimed),
    actualSigner: signer && identityOf(signer),
    signatureValid: claimed !== null && signer?.id === claimed.id,
  };
}

function identityOf({ id, name, publicKey }) {
  return { id, name, publicKey, fingerprint: fingerprint(publicKey) };
}
