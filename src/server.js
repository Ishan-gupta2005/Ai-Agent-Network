// `npm start` — open the database, seed it on first run, and serve the API.

import express from 'express';
import { config } from './config.js';
import { openDb } from './db.js';
import { listAgents } from './registry.js';
import { seedNetwork } from './seed.js';
import { createApi } from './routes/api.js';

const db = openDb(config.db.path);
if (listAgents(db).length === 0) {
  seedNetwork(db);
  console.log('Empty database: seeded the starting roster.');
}

const app = express();
app.use('/api', createApi(db));

app.listen(config.server.port, () => {
  console.log(`Agent network running at http://localhost:${config.server.port}`);
  console.log(`Profiles:    http://localhost:${config.server.port}/api/agents`);
  console.log(`Audit trail: http://localhost:${config.server.port}/api/events`);
});
