// `npm run seed` — wipe the database and recreate the starting roster.

import { config } from '../src/config.js';
import { openDb, resetDb } from '../src/db.js';
import { seedNetwork } from '../src/seed.js';

const db = openDb(config.db.path);
resetDb(db);
const agents = seedNetwork(db);

console.log(`Seeded ${agents.length} agents into ${config.db.path}\n`);
console.table(
  agents.map((agent) => ({
    name: agent.name,
    id: agent.id,
    owner: agent.owner.name,
    capabilities: Object.keys(agent.capabilities).join(', '),
    status: agent.status,
  })),
);
