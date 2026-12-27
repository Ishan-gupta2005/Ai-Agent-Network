// The agent side of identity: holding a private key and signing with it.
//
// In a real deployment each agent keeps its own private key on its own machine.
// Here all agents run in one process, so this table stands in for those separate
// secrets. The gate and the public API never import this module.

import { createEnvelope, generateKeypair } from './identity.js';
import { registerAgent } from './registry.js';

/** Create a keypair, register the public half, keep the private half. */
export function enrollAgent(db, profile) {
  const { publicKey, privateKey } = generateKeypair();
  const agent = registerAgent(db, { ...profile, publicKey });
  db.prepare('INSERT INTO keystore (agent_id, private_key) VALUES (?, ?)').run(agent.id, privateKey);
  return agent;
}

/**
 * Build an envelope signed with this agent's own private key.
 * An honest agent never sets `fields.from`. An impersonator does: it writes a
 * victim's id there, but can still only sign with the key it actually holds.
 */
export function signAs(db, agentId, fields) {
  const row = db.prepare('SELECT private_key FROM keystore WHERE agent_id = ?').get(agentId);
  if (!row) throw new Error(`No private key held for agent "${agentId}"`);
  return createEnvelope({ from: agentId, ...fields }, row.private_key);
}
