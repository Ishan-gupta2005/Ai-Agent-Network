// The audit trail: an append-only log of what happened and why.
// Rows are only ever inserted, never updated or deleted.

import { EventEmitter } from 'node:events';

const feed = new EventEmitter();
feed.setMaxListeners(0); // one listener per open dashboard tab

/** Append one event. `reasoning` is the plain-English "why" a human will read. */
export function record(db, { actor = null, type, reasoning, detail = {} }) {
  const ts = Date.now();
  const { lastInsertRowid } = db
    .prepare('INSERT INTO events (ts, actor, type, reasoning, detail) VALUES (?, ?, ?, ?, ?)')
    .run(ts, actor, type, reasoning, JSON.stringify(detail));
  const event = { seq: Number(lastInsertRowid), ts, actor, type, reasoning, detail };
  feed.emit('event', event);
  return event;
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
    .map((row) => ({ ...row, detail: JSON.parse(row.detail) }));
}
