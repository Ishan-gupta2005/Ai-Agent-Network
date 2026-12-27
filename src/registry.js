// The registry: who is on the network, who owns them, and what they may do.
// It stores public information only.

import { config } from './config.js';
import { fingerprint, verifyEnvelope } from './identity.js';
import { record } from './audit.js';

export function registerOwner(db, { id, name }) {
  db.prepare('INSERT INTO owners (id, name) VALUES (?, ?)').run(id, name);
  return { id, name };
}

/**
 * Add an agent to the network. The caller supplies only the PUBLIC key;
 * the agent id is computed from it, never chosen.
 */
export function registerAgent(db, { name, ownerId, publicKey, capabilities, scopes }) {
  validateProfile(db, { name, ownerId, capabilities, scopes });

  const id = fingerprint(publicKey);
  if (getAgent(db, id)) throw new Error('This public key is already registered');

  db.prepare(
    `INSERT INTO agents (id, name, owner_id, public_key, capabilities, scopes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, name, ownerId, publicKey, JSON.stringify(capabilities), JSON.stringify(scopes), Date.now());

  record(db, {
    actor: id,
    type: 'agent.registered',
    reasoning: `${name} joined the network. Its id ${id} is the fingerprint of its public key.`,
    detail: { name, ownerId, capabilities, scopes },
  });
  return getAgent(db, id);
}

function validateProfile(db, { name, ownerId, capabilities, scopes }) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('Agent name is required');

  const nameTaken = db.prepare('SELECT 1 FROM agents WHERE name = ?').get(name);
  if (nameTaken) throw new Error(`The name "${name}" is already taken`);

  const owner = db.prepare('SELECT 1 FROM owners WHERE id = ?').get(ownerId);
  if (!owner) throw new Error(`Unknown owner "${ownerId}"`);

  for (const [skill, level] of Object.entries(capabilities)) {
    if (!(skill in config.capabilities)) throw new Error(`Unknown capability "${skill}"`);
    if (typeof level !== 'number' || level < 0 || level > 1) {
      throw new Error(`Capability level for "${skill}" must be between 0 and 1`);
    }
  }
  for (const scope of scopes) {
    if (!(scope in config.scopes)) throw new Error(`Unknown scope "${scope}"`);
  }
}

const SELECT_PROFILE = `
  SELECT agents.*, owners.name AS owner_name
  FROM agents JOIN owners ON owners.id = agents.owner_id`;

/** One agent's public profile, or null. */
export function getAgent(db, id) {
  const row = db.prepare(`${SELECT_PROFILE} WHERE agents.id = ?`).get(id);
  return row ? toProfile(row) : null;
}

export function listAgents(db) {
  return db.prepare(`${SELECT_PROFILE} ORDER BY agents.created_at, agents.name`).all().map(toProfile);
}

/** Whose key really signed this envelope? Null if no registered key did. */
export function findSigner(db, envelope) {
  return listAgents(db).find((agent) => verifyEnvelope(envelope, agent.publicKey)) ?? null;
}

/**
 * Pause, resume, or kill an agent. The gate reads this status on every message.
 * Kill is permanent: it revokes the agent's key, and there is no way back.
 */
export function setAgentStatus(db, id, status, reason = 'No reason given') {
  if (!config.agentStatuses.includes(status)) throw new Error(`Unknown status "${status}"`);
  const agent = getAgent(db, id);
  if (!agent) throw new Error(`Unknown agent "${id}"`);
  if (agent.status === 'killed') throw new Error(`${agent.name} was killed. Its key is revoked for good.`);

  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run(status, id);
  record(db, {
    actor: id,
    type: 'agent.status_changed',
    reasoning: `${agent.name} is now ${status} (was ${agent.status}).${status === 'killed' ? ' Its key is revoked for good.' : ''} Reason: ${reason}`,
    detail: { from: agent.status, to: status },
  });
  return getAgent(db, id);
}

/** The big red button: while halted, the gate refuses every agent on the network. */
export function setNetworkHalted(db, halted, reason = 'No reason given') {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('halted', ?)").run(String(halted));
  record(db, {
    type: halted ? 'network.halted' : 'network.resumed',
    reasoning: `A human ${halted ? 'halted' : 'resumed'} the whole network. Reason: ${reason}`,
  });
}

export function isNetworkHalted(db) {
  return db.prepare("SELECT value FROM settings WHERE key = 'halted'").get()?.value === 'true';
}

function toProfile(row) {
  return {
    id: row.id,
    name: row.name,
    owner: { id: row.owner_id, name: row.owner_name },
    capabilities: JSON.parse(row.capabilities),
    scopes: JSON.parse(row.scopes),
    status: row.status,
    publicKey: row.public_key,
    createdAt: row.created_at,
  };
}
