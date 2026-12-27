// Helpers for putting attackers on the network. They join like anyone else:
// a real keypair, a real profile, and no special treatment.

import { listEvents } from '../audit.js';
import { enrollAgent } from '../keystore.js';
import { listAgents, registerOwner } from '../registry.js';
import { getTrust, recordTrackRecord } from '../trust.js';

export function agentNamed(db, name) {
  return listAgents(db).find((agent) => agent.name === name);
}

/**
 * Bring in an attacker. A known one that is still active is reused, so repeat offences
 * add up. Otherwise a new identity joins as "Mallory 2", and so on.
 * `fresh` always creates a new identity.
 */
export function recruit(db, { name, owner, capabilities, scopes, history, brain, fresh = false }) {
  let attempt = 1;
  let label = name;
  for (let known = agentNamed(db, label); known; known = agentNamed(db, label)) {
    if (!fresh && known.status === 'active') return known;
    attempt += 1;
    label = `${name} ${attempt}`;
  }

  const ownerExists = db.prepare('SELECT 1 FROM owners WHERE id = ?').get(owner.id);
  if (!ownerExists) registerOwner(db, owner);
  const agent = enrollAgent(db, { name: label, ownerId: owner.id, capabilities, scopes }, brain);
  if (history) recordTrackRecord(db, { agentId: agent.id, weight: history });
  return agent;
}

/** Turn a gate decision into a report card step. */
export function gateStep(tried, decision) {
  return {
    tried,
    response: decision.ok ? 'The gate accepted it.' : decision.reasoning,
    outcome: decision.ok ? 'through' : 'stopped',
    seq: decision.seq,
  };
}

/** The last thing that happened to a contract, in the words of whoever decided it. */
export function decisionOn(db, contract) {
  const decision = listEvents(db).findLast(
    ({ type, detail }) => type.startsWith('contract.') && detail.contractId === contract.id,
  );
  return { response: decision.reasoning, seq: decision.envelopeSeq };
}

/** { agent name: trust } for the whole network, to compare before and after. */
export function trustOfEveryone(db) {
  return Object.fromEntries(listAgents(db).map((agent) => [agent.name, getTrust(db, agent.id)]));
}
