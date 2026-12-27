// SQLite storage using Node's built-in driver (no native dependency to install).
// Every other module receives the `db` handle as its first argument.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Children before parents, so foreign keys allow the drops.
const TABLES = ['events', 'nonces', 'keystore', 'evidence', 'contracts', 'tasks', 'settings', 'agents', 'owners'];

// Raise this whenever the schema changes, so an old database file is noticed.
const SCHEMA_VERSION = 5;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS owners (
    id   TEXT PRIMARY KEY,
    name TEXT NOT NULL
  );

  -- Public profile of an agent. The id is the fingerprint of public_key.
  CREATE TABLE IF NOT EXISTS agents (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    owner_id     TEXT NOT NULL REFERENCES owners(id),
    public_key   TEXT NOT NULL UNIQUE,
    capabilities TEXT NOT NULL,              -- JSON: { skill: level 0..1 }
    scopes       TEXT NOT NULL,              -- JSON: [scope, ...]
    status       TEXT NOT NULL DEFAULT 'active',
    created_at   INTEGER NOT NULL
  );

  -- The agents' private side: secret keys, and which brain each one runs.
  -- Demo stand-in for each agent's own machine: the gate and the API never read this table.
  CREATE TABLE IF NOT EXISTS keystore (
    agent_id    TEXT PRIMARY KEY REFERENCES agents(id),
    private_key TEXT NOT NULL,
    brain       TEXT NOT NULL
  );

  -- Message ids already accepted, so a captured message cannot be replayed.
  CREATE TABLE IF NOT EXISTS nonces (
    agent_id TEXT NOT NULL,
    nonce    TEXT NOT NULL,
    seen_at  INTEGER NOT NULL,
    PRIMARY KEY (agent_id, nonce)
  );

  -- One human-requested job, coordinated by a lead agent.
  CREATE TABLE IF NOT EXISTS tasks (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    lead_id    TEXT NOT NULL REFERENCES agents(id),
    status     TEXT NOT NULL,                -- running | completed | failed | halted
    report     TEXT,                         -- JSON
    created_at INTEGER NOT NULL
  );

  -- One subtask, agreed between a requester and a worker.
  CREATE TABLE IF NOT EXISTS contracts (
    id           TEXT PRIMARY KEY,
    task_id      TEXT REFERENCES tasks(id),
    requester_id TEXT NOT NULL REFERENCES agents(id),
    worker_id    TEXT NOT NULL REFERENCES agents(id),
    capability   TEXT NOT NULL,
    status       TEXT NOT NULL,              -- offered | accepted | submitted | completed | rejected | cancelled
    input        TEXT NOT NULL,              -- JSON
    output       TEXT,                       -- JSON
    created_at   INTEGER NOT NULL
  );

  -- One row per fact that affects an agent's trust. The score is always computed from these.
  CREATE TABLE IF NOT EXISTS evidence (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id TEXT NOT NULL REFERENCES agents(id),
    kind       TEXT NOT NULL,                -- track_record | verified_work | review | security_strike | vouch | vouch_penalty
    weight     REAL NOT NULL,
    quality    REAL NOT NULL,                -- 0 (bad) to 1 (good)
    source_id  TEXT NOT NULL,                -- agent that vouches for this fact, or 'network'
    ref        TEXT NOT NULL,                -- contract id or message nonce
    note       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (subject_id, kind, source_id, ref) -- the same fact never counts twice
  );

  -- Network-wide switches, such as the global halt.
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Append-only audit trail: every decision the network makes, with its reasoning.
  -- Each row's hash covers its content and the previous row's hash (see audit.js).
  CREATE TABLE IF NOT EXISTS events (
    seq       INTEGER PRIMARY KEY,
    ts        INTEGER NOT NULL,
    actor     TEXT,
    type      TEXT NOT NULL,
    reasoning TEXT NOT NULL,
    detail    TEXT NOT NULL,                 -- JSON
    envelope  TEXT,                          -- JSON: the signed message, for gate decisions
    cause     INTEGER,                       -- seq of the gate decision that led to this event
    prev_hash TEXT NOT NULL,
    hash      TEXT NOT NULL
  );
`;

/** Open (and create if needed) the database. Pass ':memory:' for tests. */
export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  const isEmpty = !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'events'").get();
  if (isEmpty) createSchema(db);
  return db;
}

/** True if this file was created by an older version of the code. */
export function isOutdated(db) {
  return db.prepare('PRAGMA user_version').get().user_version !== SCHEMA_VERSION;
}

/** Wipe everything and start from an empty schema. */
export function resetDb(db) {
  for (const table of TABLES) db.exec(`DROP TABLE IF EXISTS ${table}`);
  createSchema(db);
}

function createSchema(db) {
  db.exec(SCHEMA);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}
