// The audit trail: an append-only log of what happened and why.
//
// Rows are only ever inserted, never updated or deleted, and the log can prove it:
// each row's hash covers its own content plus the previous row's hash. Changing or
// removing any row breaks every hash after it.

import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { canonicalize } from './identity.js';

const GENESIS = '0'.repeat(64); // what the first row points back to

const feed = new EventEmitter();
feed.setMaxListeners(0); // one listener per open dashboard tab

// While a message is being carried out, the seq of the gate decision that let it in.
let cause = null;

// ---- Writing ----

/**
 * Append one event. `reasoning` is the plain-English "why" a human will read.
 * `envelope` is the signed message, kept only for gate decisions.
 */
export function record(db, { actor = null, type, reasoning, detail = {}, envelope }) {
  const last = db.prepare('SELECT seq, hash FROM events ORDER BY seq DESC LIMIT 1').get();
  const row = {
    seq: (last?.seq ?? 0) + 1,
    ts: Date.now(),
    actor,
    type,
    reasoning,
    detail: JSON.stringify(detail),
    envelope: envelope === undefined ? null : JSON.stringify(envelope),
    cause,
    prev_hash: last?.hash ?? GENESIS,
  };
  row.hash = hashOf(row);
  db.prepare(
    `INSERT INTO events (seq, ts, actor, type, reasoning, detail, envelope, cause, prev_hash, hash)
     VALUES (:seq, :ts, :actor, :type, :reasoning, :detail, :envelope, :cause, :prev_hash, :hash)`,
  ).run(row);

  const event = toEvent(row);
  feed.emit('event', event);
  return event;
}

function hashOf({ seq, ts, actor, type, reasoning, detail, envelope, cause: causeSeq, prev_hash }) {
  const content = canonicalize({ seq, ts, actor, type, reasoning, detail, envelope, cause: causeSeq, prev_hash });
  return createHash('sha256').update(content).digest('hex');
}

/** Run `action` and mark every event it records as a consequence of event `seq`. */
export function causedBy(seq, action) {
  const outer = cause;
  cause = seq;
  try {
    return action();
  } finally {
    cause = outer;
  }
}

// ---- Verifying ----

/**
 * Recompute the whole chain. Returns { ok, count } or { ok: false, count, brokenAt, problem }.
 *
 * The chain alone cannot notice missing rows at the very end, or a full rewrite with
 * fresh hashes. A `witness` can: it is { seq, hash } of an event someone outside the
 * database remembers. The dashboard sends the last one it saw.
 */
export function verifyChain(db, witness = null) {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM events').get();
  const broken = (brokenAt, problem) => ({ ok: false, count, brokenAt, problem });

  let expectedPrev = GENESIS;
  for (const row of db.prepare('SELECT * FROM events ORDER BY seq').iterate()) {
    if (row.prev_hash !== expectedPrev) return broken(row.seq, 'An event before this one was removed or replaced.');
    if (row.hash !== hashOf(row)) return broken(row.seq, 'This event was changed after it was written.');
    expectedPrev = row.hash;
  }
  if (witness && !hasEvent(db, witness)) {
    return broken(witness.seq, 'An event this dashboard has already seen is missing or different.');
  }
  return { ok: true, count };
}

/** Is an event with exactly this seq and hash (or start of a hash) in the log? */
export function hasEvent(db, { seq, hash }) {
  const row = db.prepare('SELECT hash FROM events WHERE seq = ?').get(seq);
  return row !== undefined && hash !== '' && row.hash.startsWith(hash);
}

// ---- Reading ----

/** Call `listener(event)` for every new event, and `onReset()` when the log is wiped. */
export function subscribe(listener, onReset = () => {}) {
  feed.on('event', listener);
  feed.on('reset', onReset);
  return () => {
    feed.off('event', listener);
    feed.off('reset', onReset);
  };
}

export function announceReset() {
  feed.emit('reset');
}

/** The latest `limit` events in order, optionally only those after a given sequence number. */
export function listEvents(db, { afterSeq = 0, limit = 200 } = {}) {
  return db
    .prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq DESC LIMIT ?')
    .all(afterSeq, limit)
    .reverse()
    .map(toEvent);
}

/** How many messages the gate has let through and turned away. */
export function countGateDecisions(db) {
  const count = (type) => db.prepare('SELECT COUNT(*) AS n FROM events WHERE type = ?').get(type).n;
  return { accepted: count('gate.accepted'), rejected: count('gate.rejected') };
}

/** Envelopes can be large, so events only point to theirs. See inspector.js to read one. */
function toEvent({ seq, ts, actor, type, reasoning, detail, envelope, cause: causeSeq, hash }) {
  return {
    seq,
    ts,
    actor,
    type,
    reasoning,
    detail: JSON.parse(detail),
    envelopeSeq: envelope === null ? causeSeq : seq,
    hash,
  };
}
