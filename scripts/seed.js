// `npm run seed` — wipe the database and recreate the starting roster.

import { config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { resetNetwork } from '../src/seed.js';

const db = openDb(config.db.path);
const agents = resetNetwork(db);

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
