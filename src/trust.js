// The trust engine. A score is never stored: it is computed from the evidence rows,
// so every number can be explained line by line with explain().
//
//   trust = 100 * (priorGood + P) / (priorTotal + P + N)
//   P = sum of weight * quality * decay
//   N = sum of weight * (1 - quality) * badMultiplier * decay

import { config } from './config.js';
import { getAgent } from './registry.js';
import { record } from './audit.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NETWORK = 'network';

const round = (value, digits = 1) => Number(value.toFixed(digits));

// ---- Reading trust ----

export function getTrust(db, agentId, now = Date.now()) {
  return explain(db, agentId, now).score;
}

/**
 * Why is this agent's trust what it is? Returns the starting prior, every piece of
 * evidence with its weight, decay and effect in points, the totals, and the score.
 */
export function explain(db, agentId, now = Date.now()) {
  const agent = getAgent(db, agentId);
  if (!agent) throw new Error(`Unknown agent "${agentId}"`);

  const items = db
    .prepare('SELECT * FROM evidence WHERE subject_id = ? ORDER BY id')
    .all(agentId)
    .map((row) => measure(row, now));
  const good = items.reduce((sum, item) => sum + item.good, 0);
  const bad = items.reduce((sum, item) => sum + item.bad, 0);
  const { priorGood, priorTotal } = config.trust;

  return {
    agentId,
    name: agent.name,
    prior: { good: priorGood, total: priorTotal, score: round(scoreOf(0, 0)) },
    items: items.map((item) => ({
      ...item,
      sourceName: getAgent(db, item.source)?.name ?? 'The network',
      weight: round(item.weight, 2),
      decay: round(item.decay, 3),
      good: round(item.good, 2),
      bad: round(item.bad, 2),
      // How many points the score would move if this one item did not exist.
      effect: round(scoreOf(good, bad) - scoreOf(good - item.good, bad - item.bad)),
    })),
    totals: { good: round(good, 2), bad: round(bad, 2) },
    formula: `100 × (${priorGood} + ${round(good, 2)}) / (${priorTotal} + ${round(good, 2)} + ${round(bad, 2)})`,
    score: round(scoreOf(good, bad)),
  };
}

function scoreOf(good, bad) {
  const { priorGood, priorTotal } = config.trust;
  return (100 * (priorGood + good)) / (priorTotal + good + bad);
}

function measure(row, now) {
  const { halfLifeDays, badMultiplier } = config.trust;
  const ageDays = Math.max(0, now - row.created_at) / DAY_MS;
  const decay = 0.5 ** (ageDays / halfLifeDays);
  return {
    kind: row.kind,
    note: row.note,
    source: row.source_id,
    ref: row.ref,
    at: row.created_at,
    weight: row.weight,
    quality: row.quality,
    decay,
    good: row.weight * row.quality * decay,
    bad: row.weight * (1 - row.quality) * badMultiplier * decay,
  };
}

// ---- Recording evidence ----

/** The outcome of a contract, as judged by the agent that requested the work. */
export function recordVerifiedWork(db, { contract, passed, quality }) {
  const { factor, why } = voice(db, contract.requesterId, contract.workerId);
  addEvidence(db, {
    subjectId: contract.workerId,
    kind: 'verified_work',
    weight: config.trust.weights.verifiedWork * factor,
    // Rejected work earns nothing, even if parts of it were right.
    quality: passed ? quality : 0,
    sourceId: contract.requesterId,
    ref: contract.id,
    note: `${contract.capability} work ${passed ? 'passed' : 'FAILED'} verification (${why})`,
  });
  if (!passed) {
    const weight = config.trust.weights.verifiedWork * factor;
    chargeVoucher(db, { agentId: contract.workerId, weight, ref: contract.id, what: 'returned bad work' });
  }
}

/** A 1 to 5 star review. The k-th review of the same agent by the same reviewer counts 1/k. */
export function recordReview(db, { reviewerId, subjectId, contractId, rating }) {
  const { factor, why } = voice(db, reviewerId, subjectId);
  const { earlier } = db
    .prepare("SELECT COUNT(*) AS earlier FROM evidence WHERE subject_id = ? AND source_id = ? AND kind = 'review'")
    .get(subjectId, reviewerId);
  const k = earlier + 1;
  addEvidence(db, {
    subjectId,
    kind: 'review',
    weight: (config.trust.weights.review * factor) / k,
    quality: (rating - 1) / 4,
    sourceId: reviewerId,
    ref: contractId,
    note: `${rating}-star review, number ${k} from this reviewer (${why})`,
  });
}

/** A proven rule violation. The nonce keeps one bad message from being punished twice. */
export function recordStrike(db, { agentId, reason, nonce }) {
  addEvidence(db, {
    subjectId: agentId,
    kind: 'security_strike',
    weight: config.trust.weights.securityStrike,
    quality: 0,
    sourceId: NETWORK,
    ref: nonce,
    note: `Security strike: ${reason.replaceAll('_', ' ')}`,
  });
  const weight = config.trust.weights.securityStrike;
  chargeVoucher(db, { agentId, weight, ref: nonce, what: 'broke the security rules' });
}

/** Trust lent to a newcomer. A more trusted voucher can lend more. */
export function recordVouch(db, { voucherId, newcomerId }) {
  const { factor, why } = voice(db, voucherId, newcomerId);
  addEvidence(db, {
    subjectId: newcomerId,
    kind: 'vouch',
    weight: config.trust.weights.vouch * factor,
    quality: 1,
    sourceId: voucherId,
    ref: 'vouch',
    note: `Vouched for by a trusted agent (${why})`,
  });
}

/** Skin in the game: when a vouched-for agent does wrong, its voucher pays a share. */
function chargeVoucher(db, { agentId, weight, ref, what }) {
  const vouch = db.prepare("SELECT source_id FROM evidence WHERE subject_id = ? AND kind = 'vouch'").get(agentId);
  if (!vouch) return;
  addEvidence(db, {
    subjectId: vouch.source_id,
    kind: 'vouch_penalty',
    weight: weight * config.vouch.sharedBlame,
    quality: 0,
    sourceId: agentId,
    ref,
    note: `Shared blame: vouched for ${getAgent(db, agentId).name}, which ${what}`,
  });
}

/** Synthetic past work for the seed roster. */
export function recordTrackRecord(db, { agentId, weight }) {
  addEvidence(db, {
    subjectId: agentId,
    kind: 'track_record',
    weight,
    quality: 1,
    sourceId: NETWORK,
    ref: 'seed',
    note: 'Synthetic track record from the seed roster',
  });
}

/**
 * How much one agent's word about another counts, from 0 to 1.
 * This is the anti-Sybil rule: fresh accounts and same-owner accounts count for nothing.
 */
function voice(db, speakerId, subjectId) {
  const speaker = getAgent(db, speakerId);
  if (speaker.owner.id === getAgent(db, subjectId).owner.id) {
    return { factor: 0, why: `${speaker.name} has the same owner, so its word counts 0` };
  }
  const factor = credibility(getTrust(db, speakerId));
  return { factor, why: `${speaker.name}'s credibility ${factor.toFixed(2)}` };
}

/** An agent's trust, turned into how much its word counts: 0 at the floor, 1 at the ceiling. */
export function credibility(trust) {
  const { credibilityFloor: floor, credibilityCeiling: ceiling } = config.trust;
  return Math.min(1, Math.max(0, (trust - floor) / (ceiling - floor)));
}

function addEvidence(db, { subjectId, kind, weight, quality, sourceId, ref, note }) {
  const before = getTrust(db, subjectId);
  const { changes } = db
    .prepare(
      `INSERT OR IGNORE INTO evidence (subject_id, kind, weight, quality, source_id, ref, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(subjectId, kind, weight, quality, sourceId, ref, note, Date.now());
  if (changes === 0) return; // this fact is already on record

  const after = getTrust(db, subjectId);
  record(db, {
    actor: subjectId,
    type: 'trust.changed',
    reasoning: `${getAgent(db, subjectId).name}'s trust: ${before} → ${after}. ${note}.`,
    detail: { kind, before, after, source: sourceId },
  });
}
