// Every tunable rule of the network lives here.
// Change a value, restart the server, and the behaviour changes everywhere.

export const config = {
  server: {
    port: Number(process.env.PORT) || 3000,
    // This machine only: the dashboard controls have no login.
    host: '127.0.0.1',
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
    'task:delegate': 'Find partners, offer subtasks, and judge their results',
    'task:work': 'Accept subtasks and submit results',
    'review:write': 'Review a partner after a completed contract',
    'vouch:give': 'Vouch for a newcomer, sharing the blame if it misbehaves',
    'quiz:read': 'Read student answer sheets',
    'grades:write': 'Produce grades for answer sheets',
    'grades:read': 'Read graded results',
    'analysis:write': 'Produce class analysis from grades',
  },

  // Skills an agent can advertise. Each agent declares a level from 0 to 1 per skill.
  // `needs` lists the scopes a worker must hold before it can be hired for that skill.
  capabilities: {
    coordination: { description: 'Plans a task, hires partners, verifies their work', needs: [] },
    grading: { description: 'Scores answer sheets against an answer key', needs: ['quiz:read', 'grades:write'] },
    analysis: { description: 'Finds weak topics and students who need help', needs: ['grades:read', 'analysis:write'] },
  },

  // Every message type the gate accepts, and the scope its sender must hold.
  // What each one does is in src/actions.js.
  actions: {
    'agent.discover': { scope: 'task:delegate' },
    'task.offer': { scope: 'task:delegate' },
    'task.accept': { scope: 'task:work' },
    'task.result': { scope: 'task:work' },
    'task.verdict': { scope: 'task:delegate' },
    'task.cancel': { scope: 'task:delegate' },
    'task.report': { scope: 'task:delegate' },
    'review.post': { scope: 'review:write' },
    'vouch.give': { scope: 'vouch:give' },
  },

  // Only a human changes status. 'paused' can be resumed; 'killed' revokes the key for good.
  agentStatuses: ['active', 'paused', 'killed'],

  // trust = 100 * (priorGood + P) / (priorTotal + P + N)
  trust: {
    priorGood: 2, // with priorTotal 5, a newcomer starts at 40
    priorTotal: 5,
    badMultiplier: 2, // bad evidence counts double
    halfLifeDays: 30, // evidence loses half its weight every 30 days
    weights: {
      verifiedWork: 3,
      review: 1,
      securityStrike: 6,
      vouch: 2,
    },
    // How much an agent's word about others counts: 0 at the floor, 1 at the ceiling.
    // The floor equals the newcomer score, so sockpuppets have no voice.
    credibilityFloor: 40,
    credibilityCeiling: 100,
  },

  // Vouching: a trusted agent lends a newcomer some trust, and shares the blame if it fails.
  vouch: {
    minVoucherTrust: 70, // at 70, a vouch lifts a newcomer from 40 to exactly 50
    maxOpenVouches: 2, // untested newcomers one agent may back at a time
    sharedBlame: 0.5, // share of the newcomer's penalty that also lands on the voucher
  },

  discovery: {
    trustWeight: 0.7,
    fitWeight: 0.3,
    // Sensitive scopes demand a proven agent. A newcomer (40) cannot touch student data.
    minTrustForScope: { 'quiz:read': 50, 'grades:read': 50 },
    defaultMinTrust: 20,
  },

  // How the lead checks work it receives. Fully deterministic: same input, same verdict.
  verification: {
    sampleSeed: 7, // decides which rows get re-checked
    gradingSampleSize: 6,
    analysisTopicSample: 3,
    analysisStudentSample: 8,
    passQuality: 0.95, // share of checked items that must be right
    // Fake answer sheets hidden in the pile. Each lists the questions (from 0) it gets wrong,
    // so the lead already knows the right grade.
    canaries: [{ wrongQuestions: [1, 4, 8] }, { wrongQuestions: [0, 2, 3, 6, 7, 9] }],
  },

  task: {
    maxAttemptsPerSubtask: 5,
    // Slow the agents down so a human can watch and intervene.
    delays: {
      stepMs: 900, // between steps
      workMs: 4000, // while a worker is busy: the window for hitting Pause
    },
  },

  report: {
    weakTopicBelowPercent: 60,
    studentNeedsHelpBelowPercent: 50,
  },
};
