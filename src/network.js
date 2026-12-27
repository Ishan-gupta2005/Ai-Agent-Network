// THE GATE. Every agent action enters the network through submit().
// A message is accepted only if it passes every check below, in order.
// Accepted or rejected, the decision and its reasoning go into the audit trail.
// An accepted message is then carried out by its action (see actions.js).

import { config } from './config.js';
import { verifyEnvelope } from './identity.js';
import { findSigner, getAgent, isNetworkHalted } from './registry.js';
import { causedBy, record } from './audit.js';
import { recordStrike } from './trust.js';
import { ACTIONS } from './actions.js';

// The order is the policy: prove who is speaking first, then decide what they may do.
const CHECKS = [
  checkShape,
  checkSenderIsRegistered,
  checkSignature,
  checkKeyNotRevoked,
  checkFreshness,
  checkNotReplayed,
  checkNetworkIsRunning,
  checkSenderIsActive,
  checkScope,
  checkRecipient,
  checkActionRules,
];

/**
 * Submit a signed envelope to the network.
 * Returns { ok: true, seq, result } or { ok: false, seq, reason, reasoning, detail }.
 * `seq` is the audit event that recorded the decision.
 */
export function submit(db, envelope) {
  // ctx.sender is who the gate has established is speaking, not who the message claims.
  const ctx = { db, envelope, now: Date.now(), sender: null };

  for (const check of CHECKS) {
    const rejection = check(ctx);
    if (rejection) {
      const { seq } = record(db, {
        actor: ctx.sender?.id ?? null,
        type: 'gate.rejected',
        reasoning: rejection.reasoning,
        detail: { reason: rejection.reason, messageType: envelope?.type, to: envelope?.to, ...rejection.detail },
        envelope: envelope ?? null,
      });
      if (rejection.strike) {
        const strike = { agentId: rejection.strike, reason: rejection.reason, nonce: envelope.nonce };
        causedBy(seq, () => recordStrike(db, strike));
      }
      return { ok: false, seq, detail: {}, ...rejection };
    }
  }

  const { seq } = record(db, {
    actor: ctx.sender.id,
    type: 'gate.accepted',
    reasoning: `Accepted "${envelope.type}" from ${ctx.sender.name}: signature valid, message fresh, sender active and holding the required scope.`,
    detail: { messageType: envelope.type, to: envelope.to, nonce: envelope.nonce },
    envelope,
  });
  return { ok: true, seq, result: causedBy(seq, () => ACTIONS[envelope.type].apply(ctx)) };
}

// ---- Checks. Each returns null to pass, or { reason, reasoning, detail?, strike? } to reject.
// `strike` names an agent whose own key proves it broke the rules; it loses trust. ----

function checkShape({ envelope }) {
  const e = envelope;
  const wellFormed =
    e !== null &&
    typeof e === 'object' &&
    typeof e.from === 'string' &&
    (e.to === null || typeof e.to === 'string') &&
    typeof e.type === 'string' &&
    e.payload !== null &&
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

function checkSignature(ctx) {
  const { db, envelope, sender } = ctx;
  if (verifyEnvelope(envelope, sender.publicKey)) return null;

  // The claimed sender did not sign this. Find out who did, if anyone we know.
  const signer = findSigner(db, envelope);
  ctx.sender = signer; // the audit trail must blame the forger, never the victim
  const attribution = signer
    ? `It was signed by ${signer.name}'s key, so ${signer.name} is impersonating ${sender.name}.`
    : 'The signing key is not registered, so the forger cannot be identified.';

  return {
    reason: 'bad_signature',
    reasoning: `Rejected: the message claims to be from ${sender.name}, but the signature does not match ${sender.name}'s registered key. ${attribution}`,
    detail: { claimedSender: sender.id, signedBy: signer?.id ?? null },
    strike: signer?.id,
  };
}

// A killed agent's key is dead for good, whatever the message says.
function checkKeyNotRevoked({ sender }) {
  if (sender.status !== 'killed') return null;
  return {
    reason: 'key_revoked',
    reasoning: `Rejected: a human killed ${sender.name}, so its key is permanently revoked.`,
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
// No strike here: a replayed message carries the victim's signature, not the replayer's.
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

function checkNetworkIsRunning({ db, sender }) {
  if (!isNetworkHalted(db)) return null;
  return {
    reason: 'network_halted',
    reasoning: `Rejected: a human has halted the whole network, so ${sender.name} may not act.`,
  };
}

// The pause button. A human sets the status; the gate enforces it on every message.
function checkSenderIsActive({ sender }) {
  if (sender.status === 'active') return null;
  return {
    reason: 'agent_paused',
    reasoning: `Rejected: ${sender.name} is paused and may not act until a human resumes it.`,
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
    strike: sender.id,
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
      detail: { recipient: recipient.id },
    };
  }
  return null;
}

// Rules specific to one message type, such as "only the hired worker may submit".
function checkActionRules(ctx) {
  return ACTIONS[ctx.envelope.type].check(ctx);
}
