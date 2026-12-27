// THE GATE. Every agent action enters the network through submit().
// A message is accepted only if it passes every check below, in order.
// Accepted or rejected, the decision and its reasoning go into the audit trail.

import { config } from './config.js';
import { verifyEnvelope } from './identity.js';
import { getAgent, listAgents } from './registry.js';
import { record } from './audit.js';

// The order is the policy: prove who is speaking first, then decide what they may do.
const CHECKS = [
  checkShape,
  checkSenderIsRegistered,
  checkSignature,
  checkFreshness,
  checkNotReplayed,
  checkSenderIsActive,
  checkScope,
  checkRecipient,
];

/**
 * Submit a signed envelope to the network.
 * Returns { ok: true, envelope } or { ok: false, reason, reasoning, detail }.
 */
export function submit(db, envelope) {
  const ctx = { db, envelope, now: Date.now(), sender: null };

  for (const check of CHECKS) {
    const rejection = check(ctx);
    if (rejection) {
      record(db, {
        actor: typeof envelope?.from === 'string' ? envelope.from : null,
        type: 'gate.rejected',
        reasoning: rejection.reasoning,
        detail: { reason: rejection.reason, messageType: envelope?.type, ...rejection.detail },
      });
      return { ok: false, detail: {}, ...rejection };
    }
  }

  record(db, {
    actor: ctx.sender.id,
    type: 'gate.accepted',
    reasoning: `Accepted "${envelope.type}" from ${ctx.sender.name}: signature valid, message fresh, sender active and holding the required scope.`,
    detail: { messageType: envelope.type, to: envelope.to, nonce: envelope.nonce },
  });
  return { ok: true, envelope };
}

// ---- Checks. Each returns null to pass, or { reason, reasoning, detail? } to reject. ----

function checkShape({ envelope }) {
  const e = envelope;
  const wellFormed =
    e !== null &&
    typeof e === 'object' &&
    typeof e.from === 'string' &&
    (e.to === null || typeof e.to === 'string') &&
    typeof e.type === 'string' &&
    typeof e.payload === 'object' &&
    typeof e.nonce === 'string' &&
    Number.isFinite(e.ts) &&
    typeof e.sig === 'string';

  if (wellFormed) return null;
  return { reason: 'malformed', reasoning: 'Rejected: the message is missing required envelope fields.' };
}

function checkSenderIsRegistered(ctx) {
  ctx.sender = getAgent(ctx.db, ctx.envelope.from);
  if (ctx.sender) return null;
  return {
    reason: 'unknown_sender',
    reasoning: `Rejected: no agent with id ${ctx.envelope.from} is registered.`,
  };
}

function checkSignature({ db, envelope, sender }) {
  if (verifyEnvelope(envelope, sender.publicKey)) return null;

  // The claimed sender did not sign this. Find out who did, if anyone we know.
  const signer = listAgents(db).find((agent) => verifyEnvelope(envelope, agent.publicKey));
  const attribution = signer
    ? `It was signed by ${signer.name}'s key, so ${signer.name} is impersonating ${sender.name}.`
    : 'The signing key is not registered, so the forger cannot be identified.';

  return {
    reason: 'bad_signature',
    reasoning: `Rejected: the message claims to be from ${sender.name}, but the signature does not match ${sender.name}'s registered key. ${attribution}`,
    detail: { claimedSender: sender.id, signedBy: signer?.id ?? null },
  };
}

function checkFreshness({ envelope, sender, now }) {
  const ageMs = now - envelope.ts;
  if (Math.abs(ageMs) <= config.gate.maxClockSkewMs) return null;
  return {
    reason: 'stale',
    reasoning: `Rejected: the message from ${sender.name} is timestamped ${Math.round(ageMs / 1000)}s away from now; the limit is ${config.gate.maxClockSkewMs / 1000}s.`,
    detail: { ageMs },
  };
}

// Passing this check records the nonce, so the same envelope can never pass twice.
function checkNotReplayed({ db, envelope, sender, now }) {
  const seen = db
    .prepare('SELECT 1 FROM nonces WHERE agent_id = ? AND nonce = ?')
    .get(sender.id, envelope.nonce);
  if (seen) {
    return {
      reason: 'replay',
      reasoning: `Rejected: this exact message from ${sender.name} was already accepted once. A copy of a genuine message is being replayed.`,
      detail: { nonce: envelope.nonce },
    };
  }

  db.prepare('INSERT INTO nonces (agent_id, nonce, seen_at) VALUES (?, ?, ?)').run(sender.id, envelope.nonce, now);
  // Anything older than twice the skew window is already rejected as stale, so forget it.
  db.prepare('DELETE FROM nonces WHERE seen_at < ?').run(now - 2 * config.gate.maxClockSkewMs);
  return null;
}

// The kill switch. A human sets the status; the gate enforces it on every message.
function checkSenderIsActive({ sender }) {
  if (sender.status === 'active') return null;
  return {
    reason: `sender_${sender.status}`,
    reasoning: `Rejected: ${sender.name} is ${sender.status} and may not act until a human reactivates it.`,
  };
}

function checkScope({ envelope, sender }) {
  const action = config.actions[envelope.type];
  if (!action) {
    return {
      reason: 'unknown_action',
      reasoning: `Rejected: "${envelope.type}" is not an action this network supports.`,
    };
  }
  if (sender.scopes.includes(action.scope)) return null;
  return {
    reason: 'scope_denied',
    reasoning: `Rejected: "${envelope.type}" requires the scope "${action.scope}", which ${sender.name}'s owner has not granted.`,
    detail: { requiredScope: action.scope, heldScopes: sender.scopes },
  };
}

function checkRecipient({ db, envelope }) {
  if (envelope.to === null) return null; // addressed to the network itself

  const recipient = getAgent(db, envelope.to);
  if (!recipient) {
    return {
      reason: 'unknown_recipient',
      reasoning: `Rejected: the recipient ${envelope.to} is not a registered agent.`,
    };
  }
  if (recipient.status !== 'active') {
    return {
      reason: 'recipient_unavailable',
      reasoning: `Rejected: the recipient ${recipient.name} is ${recipient.status}.`,
    };
  }
  return null;
}
