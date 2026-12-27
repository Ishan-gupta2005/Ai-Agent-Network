// The dashboard's backend: read the network's state, stream its audit trail live,
// and carry out human controls. Agents never use this; they go through the gate.

import express, { Router } from 'express';
import { ATTACKS, runAttack } from '../attacks/index.js';
import { config } from '../config.js';
import { listEvents, subscribe } from '../audit.js';
import { getLatestTask, listContracts } from '../contracts.js';
import { inspectMessage } from '../inspector.js';
import { getAgent, isNetworkHalted, listAgents, setAgentStatus, setNetworkHalted } from '../registry.js';
import { runQuizReport } from '../tasks/quizReport.js';
import { explain, getTrust } from '../trust.js';

const OPERATOR = 'Human operator, from the dashboard';

export function createApi(db) {
  const api = Router();
  let runningAttack = null;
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
      attacks: Object.entries(ATTACKS).map(([name, { title, pitch }]) => ({ name, title, pitch })),
      runningAttack,
      // Below this, the network will not let an agent handle student data.
      dataTrustMinimum: config.discovery.minTrustForScope['quiz:read'],
    });
  });

  api.get('/agents', (req, res) => res.json(listAgents(db).map((agent) => describe(db, agent))));
  api.get('/agents/:id', (req, res) => res.json(describe(db, req.agent)));
  api.get('/agents/:id/trust', (req, res) => res.json(explain(db, req.agent.id)));
  api.get('/events', (req, res) => res.json(listEvents(db, { afterSeq: Number(req.query.after) || 0 })));

  // Server-Sent Events. After a dropped connection the browser reconnects by itself and
  // sends the last id it saw, so it receives exactly the events it missed.
  api.get('/events/stream', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const send = (event) => res.write(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`);
    res.write('\n');
    listEvents(db, { afterSeq: Number(req.get('Last-Event-ID')) || 0 }).forEach(send);
    res.on('close', subscribe(send));
  });

  // The signed message behind an audit event, with its signature checked again.
  api.get('/events/:seq/envelope', (req, res) => {
    const message = inspectMessage(db, Number(req.params.seq));
    if (!message) return res.status(404).json({ error: 'No signed message for this event' });
    res.json(message);
  });

  // ---- Human controls ----

  // One thing at a time: tasks and attacks would muddle each other's story.
  function requireIdle(req, res, next) {
    const busy =
      (isNetworkHalted(db) && 'The network is halted. Resume it first.') ||
      (runningAttack && 'An attack is already running.') ||
      (getLatestTask(db)?.status === 'running' && 'A task is already running.');
    if (busy) res.status(409).json({ error: busy });
    else next();
  }

  api.post('/tasks/quiz-report', requireIdle, (req, res) => {
    // Runs in the background; the dashboard follows it through the event stream.
    runQuizReport(db).catch((error) => console.error('Quiz report task crashed:', error));
    res.status(202).json({ taskId: getLatestTask(db).id });
  });

  api.post('/attacks/:name', requireIdle, (req, res) => {
    const { name } = req.params;
    if (!Object.hasOwn(ATTACKS, name)) return res.status(404).json({ error: 'No such attack' });
    runningAttack = name;
    // The report card arrives on the event stream as "attack.finished".
    runAttack(db, name)
      .catch((error) => console.error(`Attack "${name}" crashed:`, error))
      .finally(() => (runningAttack = null));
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
    setNetworkHalted(db, halted, OPERATOR);
    res.json({ halted });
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
