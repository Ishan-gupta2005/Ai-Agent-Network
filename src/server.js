// `npm start` — open the database, seed it on first run, and serve the dashboard.

import express from 'express';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { openDb } from './db.js';
import { stopInterruptedTasks } from './contracts.js';
import { listAgents } from './registry.js';
import { seedNetwork } from './seed.js';
import { createApi } from './routes/api.js';

const db = openDb(config.db.path);
if (listAgents(db).length === 0) {
  seedNetwork(db);
  console.log('Empty database: seeded the starting roster.');
}
stopInterruptedTasks(db);

const app = express();
app.use('/api', createApi(db));
app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

const { port, host } = config.server;
app.listen(port, host, (error) => {
  if (error) {
    const hint = error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to use another.` : error.message;
    console.error(`Could not start: ${hint}`);
    process.exit(1);
  }
  console.log(`Agent network dashboard: http://localhost:${port}`);
});
