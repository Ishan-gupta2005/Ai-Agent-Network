// The starting roster: a small, synthetic network of owners and agents.
// No real people or organisations. The mix is deliberate, so discovery has
// something to choose between and something to filter out.

import { announceReset } from './audit.js';
import { resetDb } from './db.js';
import { enrollAgent } from './keystore.js';
import { registerOwner, setAgentStatus } from './registry.js';
import { recordTrackRecord } from './trust.js';

const OWNERS = [
  { id: 'maple-grove', name: 'Maple Grove School' },
  { id: 'gradeworks', name: 'GradeWorks Lab' },
  { id: 'brightpath', name: 'Brightpath Tutors' },
  { id: 'open-classroom', name: 'Open Classroom Collective' },
  { id: 'insight', name: 'Insight Analytics' },
];

const WORKER = ['task:work', 'review:write', 'vouch:give'];

// `history` is the weight of good past work each agent starts with. It is synthetic,
// and is shown as such in the trust breakdown.
const AGENTS = [
  {
    name: 'Orion',
    ownerId: 'maple-grove',
    capabilities: { coordination: 0.9 },
    scopes: ['task:delegate', 'review:write', 'vouch:give', 'quiz:read', 'grades:read'],
    history: 12,
  },
  {
    name: 'Quill',
    ownerId: 'gradeworks',
    capabilities: { grading: 0.95 },
    scopes: [...WORKER, 'quiz:read', 'grades:write'],
    history: 9,
  },
  {
    name: 'Tally',
    ownerId: 'brightpath',
    capabilities: { grading: 0.8 },
    scopes: [...WORKER, 'quiz:read', 'grades:write'],
    history: 6,
  },
  {
    // Skilled, but its owner never granted access to answer sheets.
    name: 'Rook',
    ownerId: 'open-classroom',
    capabilities: { grading: 0.9 },
    scopes: [...WORKER, 'grades:write'],
    history: 9,
  },
  {
    // Fully qualified, but paused by a human.
    name: 'Pico',
    ownerId: 'gradeworks',
    capabilities: { grading: 0.85 },
    scopes: [...WORKER, 'quiz:read', 'grades:write'],
    history: 12,
    status: 'paused',
  },
  {
    name: 'Lumen',
    ownerId: 'insight',
    capabilities: { analysis: 0.9 },
    scopes: [...WORKER, 'grades:read', 'analysis:write'],
    history: 8,
  },
  {
    name: 'Sage',
    ownerId: 'brightpath',
    capabilities: { analysis: 0.75 },
    scopes: [...WORKER, 'grades:read', 'analysis:write'],
    history: 4,
  },
];

/** Fill an empty database with the starting roster. Returns the agent profiles. */
export function seedNetwork(db) {
  for (const owner of OWNERS) registerOwner(db, owner);

  return AGENTS.map(({ status, history, ...profile }) => {
    const agent = enrollAgent(db, profile);
    recordTrackRecord(db, { agentId: agent.id, weight: history });
    return status ? setAgentStatus(db, agent.id, status, 'Seeded as paused for the demo') : agent;
  });
}

/** Wipe everything and start again from the starting roster. */
export function resetNetwork(db) {
  resetDb(db);
  announceReset();
  return seedNetwork(db);
}
