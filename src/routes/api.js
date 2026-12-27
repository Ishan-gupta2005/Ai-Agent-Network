// Read-only JSON API for profiles and the audit trail.

import { Router } from 'express';
import { config } from '../config.js';
import { getAgent, listAgents } from '../registry.js';
import { listEvents } from '../audit.js';
import { explain, getTrust } from '../trust.js';

export function createApi(db) {
  const api = Router();

  api.get('/agents', (req, res) => {
    res.json(listAgents(db).map((agent) => describe(db, agent)));
  });

  api.get('/agents/:id', (req, res) => {
    const agent = getAgent(db, req.params.id);
    if (!agent) return res.status(404).json({ error: 'No such agent' });
    res.json(describe(db, agent));
  });

  api.get('/agents/:id/trust', (req, res) => {
    if (!getAgent(db, req.params.id)) return res.status(404).json({ error: 'No such agent' });
    res.json(explain(db, req.params.id));
  });

  api.get('/events', (req, res) => {
    res.json(listEvents(db, { afterSeq: Number(req.query.after) || 0 }));
  });

  return api;
}

/** A profile with its trust score, and each scope spelled out in plain English. */
function describe(db, agent) {
  return {
    ...agent,
    trust: getTrust(db, agent.id),
    scopes: agent.scopes.map((scope) => ({ scope, allows: config.scopes[scope] })),
  };
}
