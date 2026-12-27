// Every tunable rule of the network lives here.
// Change a value, restart the server, and the behaviour changes everywhere.

export const config = {
  server: {
    port: Number(process.env.PORT) || 3000,
  },

  db: {
    path: process.env.DB_PATH || 'data/network.db',
  },

  gate: {
    // A message whose timestamp is further than this from "now" is rejected as stale.
    // Replays inside the window are caught by the nonce check instead.
    maxClockSkewMs: 60_000,
  },

  // Permission scopes an owner can grant to an agent.
  scopes: {
    'task:delegate': 'Offer subtasks to other agents',
    'task:work': 'Accept subtasks and submit results',
    'review:write': 'Review a partner after a completed contract',
    'quiz:read': 'Read student answer sheets',
    'grades:write': 'Produce grades for answer sheets',
    'grades:read': 'Read graded results',
    'analysis:write': 'Produce class analysis from grades',
  },

  // Skills an agent can advertise. Each agent declares a level from 0 to 1 per skill.
  capabilities: {
    coordination: 'Plans a task, hires partners, verifies their work',
    grading: 'Scores answer sheets against an answer key',
    analysis: 'Finds weak topics and students who need help',
  },

  // Every message type the gate accepts, and the scope its sender must hold.
  actions: {
    'task.offer': { scope: 'task:delegate' },
    'task.accept': { scope: 'task:work' },
    'task.result': { scope: 'task:work' },
    'review.post': { scope: 'review:write' },
  },

  // 'paused' and 'killed' agents are blocked by the gate. Only a human changes status.
  agentStatuses: ['active', 'paused', 'killed'],
};
