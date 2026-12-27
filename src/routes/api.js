// The dashboard's backend: read the network's state, stream its audit trail live,
// and carry out human controls. Agents never use this; they go through the gate.

import express, { Router } from 'express';
import { ATTACKS, runAttack } from '../attacks/index.js';
import { config } from '../config.js';
import { countGateDecisions, hasEvent, listEvents, subscribe, verifyChain } from '../audit.js';
import { getLatestTask, listContracts } from '../contracts.js';
import { inspectMessage } from '../inspector.js';
import { getAgent, isNetworkHalted, listAgents, setAgentStatus, setNetworkHalted } from '../registry.js';
import { resetNetwork } from '../seed.js';
import { runQuizReport } from '../tasks/quizReport.js';
import { explain, getTrust } from '../trust.js';
import { listVouches } from '../vouching.js';

const OPERATOR = 'Human operator, from the dashboard';

export function createApi(db) {
  const api = Router();
  // The task or scenario running in the background: { attack: name or null, done: promise }.
  let job = null;
  let resetting = false;

  api.use(express.json());
  api.use(requireJsonPosts);
  api.param('id', (req, res, next, id) => {
    req.agent = getAgent(db, id);
    if (req.agent) next();
    else res.status(404).json({ error: 'No such agent' });
  });

  // ---- Reading ----

  api.get('/state', (req, res) => {
    const task = getLatestTask(db);
    res.json({
      halted: isNetworkHalted(db),
      agents: listAgents(db).map((agent) => describe(db, agent)),
      task: task && { ...task, contracts: listContracts(db, task.id) },
      scenarios: Object.entries(ATTACKS).map(([name, { group, title, pitch }]) => ({ name, group, title, pitch })),
      runningScenario: job?.attack ?? null,
      vouches: listVouches(db),
      gate: countGateDecisions(db),
      // Below this, the network will not let an agent handle student data.
      dataTrustMinimum: config.discovery.minTrustForScope['quiz:read'],
    });
  });

  api.get('/agents', (req, res) => res.json(listAgents(db).map((agent) => describe(db, agent))));
  api.get('/agents/:id', (req, res) => res.json(describe(db, req.agent)));
  api.get('/agents/:id/trust', (req, res) => res.json(explain(db, req.agent.id)));
  api.get('/events', (req, res) => res.json(listEvents(db, { afterSeq: Number(req.query.after) || 0 })));

  // Server-Sent Events. After a dropped connection the browser reconnects by itself and
  // sends the last id it saw, so it receives exactly the events it missed. The id holds
  // part of the event's hash: if that no longer matches, the log was reset meanwhile.
  api.get('/events/stream', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const send = (event) =>
      res.write(`id: ${event.seq}.${event.hash.slice(0, 12)}\ndata: ${JSON.stringify(event)}\n\n`);
    const sendReset = () => res.write('event: reset\ndata: {}\n\n');
    res.write('\n');

    const [seq, hash = ''] = (req.get('Last-Event-ID') ?? '').split('.');
    const known = hasEvent(db, { seq: Number(seq), hash });
    if (!known) sendReset();
    listEvents(db, { afterSeq: known ? Number(seq) : 0 }).forEach(send);
    res.on('close', subscribe(send, sendReset));
  });

  // The signed message behind an audit event, with its signature checked again.
  api.get('/events/:seq/envelope', (req, res) => {
    const message = inspectMessage(db, Number(req.params.seq));
    if (!message) return res.status(404).json({ error: 'No signed message for this event' });
    res.json(message);
  });

  // Pass ?seq=&hash= of an event you remember to also catch a rewritten or shortened log.
  api.get('/audit/verify', (req, res) => {
    const { seq, hash } = req.query;
    res.json(verifyChain(db, seq && hash ? { seq: Number(seq), hash: String(hash) } : null));
  });

  // ---- Human controls ----

  // One thing at a time: tasks and attacks would muddle each other's story.
  function requireIdle(req, res, next) {
    const busy =
      (resetting && 'The demo is being reset.') ||
      (isNetworkHalted(db) && 'The network is halted. Resume it first.') ||
      (job && 'Something is already running. Let it finish first.');
    if (busy) res.status(409).json({ error: busy });
    else next();
  }

  /** Run in the background. The dashboard follows along through the event stream. */
  function start(attack, work) {
    const done = work()
      .catch((error) => console.error('Background job crashed:', error))
      .finally(() => (job = null));
    job = { attack, done };
  }

  api.post('/tasks/quiz-report', requireIdle, (req, res) => {
    start(null, () => runQuizReport(db));
    res.status(202).json({ taskId: getLatestTask(db).id });
  });

  api.post('/attacks/:name', requireIdle, (req, res) => {
    const { name } = req.params;
    if (!Object.hasOwn(ATTACKS, name)) return res.status(404).json({ error: 'No such attack' });
    start(name, () => runAttack(db, name));
    res.status(202).json({ attack: name });
  });

  api.post('/agents/:id/status', (req, res) => {
    const { status } = req.body;
    if (!config.agentStatuses.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${config.agentStatuses.join(', ')}` });
    }
    if (req.agent.status === 'killed') {
      return res.status(409).json({ error: `${req.agent.name} was killed. That is permanent.` });
    }
    res.json(describe(db, setAgentStatus(db, req.agent.id, status, OPERATOR)));
  });

  api.post('/network/halt', (req, res) => {
    const { halted } = req.body;
    if (typeof halted !== 'boolean') return res.status(400).json({ error: '"halted" must be true or false' });
    if (resetting) return res.status(409).json({ error: 'The demo is being reset.' });
    setNetworkHalted(db, halted, OPERATOR);
    res.json({ halted });
  });

  // Never wipe the database under a running task: halt the network so the task ends at
  // its next step, wait for that, and only then start over.
  api.post('/reset', async (req, res) => {
    if (resetting) return res.status(409).json({ error: 'The demo is already being reset.' });
    resetting = true;
    try {
      if (job) {
        setNetworkHalted(db, true, 'Resetting the demo');
        await job.done;
      }
      resetNetwork(db);
    } finally {
      resetting = false;
    }
    res.json({ ok: true });
  });

  return api;
}

/** Other websites cannot send JSON here without a CORS grant, so they cannot press our buttons. */
function requireJsonPosts(req, res, next) {
  if (req.method === 'POST' && !req.is('application/json')) {
    return res.status(415).json({ error: 'Send JSON' });
  }
  next();
}

/** A profile with its trust score, and each scope spelled out in plain English. */
function describe(db, agent) {
  return {
    ...agent,
    trust: getTrust(db, agent.id),
    scopes: agent.scopes.map((scope) => ({ scope, allows: config.scopes[scope] })),
  };
}
