// Read-only JSON API for profiles and the audit trail.

import { Router } from 'express';
import { config } from '../config.js';
import { getAgent, listAgents } from '../registry.js';
import { listEvents } from '../audit.js';

export function createApi(db) {
  const api = Router();

  api.get('/agents', (req, res) => {
    res.json(listAgents(db).map(describe));
  });

  api.get('/agents/:id', (req, res) => {
    const agent = getAgent(db, req.params.id);
    if (!agent) return res.status(404).json({ error: 'No such agent' });
    res.json(describe(agent));
  });

  api.get('/events', (req, res) => {
    res.json(listEvents(db, { afterSeq: Number(req.query.after) || 0 }));
  });

  return api;
}

/** A profile with each scope spelled out in plain English for the reader. */
function describe(agent) {
  return {
    ...agent,
    scopes: agent.scopes.map((scope) => ({ scope, allows: config.scopes[scope] })),
  };
}
