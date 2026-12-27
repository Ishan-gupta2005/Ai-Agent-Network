// The starting roster: a small, synthetic network of owners and agents.
// No real people or organisations. The mix is deliberate, so discovery has
// something to choose between and something to filter out.

import { enrollAgent } from './keystore.js';
import { registerOwner, setAgentStatus } from './registry.js';

const OWNERS = [
  { id: 'maple-grove', name: 'Maple Grove School' },
  { id: 'gradeworks', name: 'GradeWorks Lab' },
  { id: 'brightpath', name: 'Brightpath Tutors' },
  { id: 'open-classroom', name: 'Open Classroom Collective' },
  { id: 'insight', name: 'Insight Analytics' },
];

const WORKER = ['task:work', 'review:write'];

const AGENTS = [
  {
    name: 'Orion',
    ownerId: 'maple-grove',
    capabilities: { coordination: 0.9 },
    scopes: ['task:delegate', 'review:write', 'quiz:read', 'grades:read'],
  },
  {
    name: 'Quill',
    ownerId: 'gradeworks',
    capabilities: { grading: 0.95 },
    scopes: [...WORKER, 'quiz:read', 'grades:write'],
  },
  {
    name: 'Tally',
    ownerId: 'brightpath',
    capabilities: { grading: 0.8 },
    scopes: [...WORKER, 'quiz:read', 'grades:write'],
  },
  {
    // Skilled, but its owner never granted access to answer sheets.
    name: 'Rook',
    ownerId: 'open-classroom',
    capabilities: { grading: 0.9 },
    scopes: [...WORKER, 'grades:write'],
  },
  {
    // Fully qualified, but paused by a human.
    name: 'Pico',
    ownerId: 'gradeworks',
    capabilities: { grading: 0.85 },
    scopes: [...WORKER, 'quiz:read', 'grades:write'],
    status: 'paused',
  },
  {
    name: 'Lumen',
    ownerId: 'insight',
    capabilities: { analysis: 0.9 },
    scopes: [...WORKER, 'grades:read', 'analysis:write'],
  },
  {
    name: 'Sage',
    ownerId: 'brightpath',
    capabilities: { analysis: 0.75 },
    scopes: [...WORKER, 'grades:read', 'analysis:write'],
  },
];

/** Fill an empty database with the starting roster. Returns the agent profiles. */
export function seedNetwork(db) {
  for (const owner of OWNERS) registerOwner(db, owner);

  return AGENTS.map(({ status, ...profile }) => {
    const agent = enrollAgent(db, profile);
    return status ? setAgentStatus(db, agent.id, status, 'Seeded as paused for the demo') : agent;
  });
}
