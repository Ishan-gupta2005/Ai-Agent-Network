// The audit trail: an append-only log of what happened and why.
// Rows are only ever inserted, never updated or deleted.

import { EventEmitter } from 'node:events';

const feed = new EventEmitter();
feed.setMaxListeners(0); // one listener per open dashboard tab

// While a message is being carried out, the seq of the gate decision that let it in.
let cause = null;

/**
 * Append one event. `reasoning` is the plain-English "why" a human will read.
 * `envelope` is the signed message, kept only for gate decisions.
 */
export function record(db, { actor = null, type, reasoning, detail = {}, envelope }) {
  const row = {
    ts: Date.now(),
    actor,
    type,
    reasoning,
    detail: JSON.stringify(detail),
    envelope: envelope === undefined ? null : JSON.stringify(envelope),
    cause,
  };
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO events (ts, actor, type, reasoning, detail, envelope, cause)
       VALUES (:ts, :actor, :type, :reasoning, :detail, :envelope, :cause)`,
    )
    .run(row);
  const event = toEvent({ ...row, seq: Number(lastInsertRowid) });
  feed.emit('event', event);
  return event;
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

/** Call `listener(event)` for every new event. Returns a function that unsubscribes. */
export function subscribe(listener) {
  feed.on('event', listener);
  return () => feed.off('event', listener);
}

/** The latest `limit` events in order, optionally only those after a given sequence number. */
export function listEvents(db, { afterSeq = 0, limit = 200 } = {}) {
  return db
    .prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq DESC LIMIT ?')
    .all(afterSeq, limit)
    .reverse()
    .map(toEvent);
}

/** Envelopes can be large, so events only point to theirs. See inspector.js to read one. */
function toEvent({ seq, ts, actor, type, reasoning, detail, envelope, cause: causeSeq }) {
  return {
    seq,
    ts,
    actor,
    type,
    reasoning,
    detail: JSON.parse(detail),
    envelopeSeq: envelope === null ? causeSeq : seq,
  };
}
