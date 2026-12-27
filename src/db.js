// SQLite storage using Node's built-in driver (no native dependency to install).
// Every other module receives the `db` handle as its first argument.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const TABLES = ['events', 'nonces', 'keystore', 'agents', 'owners'];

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

  -- Private keys. Demo stand-in for each agent's own secret storage:
  -- the gate and the public API never read this table.
  CREATE TABLE IF NOT EXISTS keystore (
    agent_id    TEXT PRIMARY KEY REFERENCES agents(id),
    private_key TEXT NOT NULL
  );

  -- Message ids already accepted, so a captured message cannot be replayed.
  CREATE TABLE IF NOT EXISTS nonces (
    agent_id TEXT NOT NULL,
    nonce    TEXT NOT NULL,
    seen_at  INTEGER NOT NULL,
    PRIMARY KEY (agent_id, nonce)
  );

  -- Append-only audit trail: every decision the network makes, with its reasoning.
  CREATE TABLE IF NOT EXISTS events (
    seq       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts        INTEGER NOT NULL,
    actor     TEXT,
    type      TEXT NOT NULL,
    reasoning TEXT NOT NULL,
    detail    TEXT NOT NULL                  -- JSON
  );
`;

/** Open (and create if needed) the database. Pass ':memory:' for tests. */
export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

/** Wipe everything and start from an empty schema. */
export function resetDb(db) {
  for (const table of TABLES) db.exec(`DROP TABLE IF EXISTS ${table}`);
  db.exec(SCHEMA);
}
