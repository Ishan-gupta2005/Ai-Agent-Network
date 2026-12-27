// `npm run attack -- <name>` — run one attack (or "all") on a fresh in-memory network
// and print its report card. Your dashboard's database is not touched.

import { styleText } from 'node:util';
import { ATTACKS, runAttack } from '../src/attacks/index.js';
import { subscribe } from '../src/audit.js';
import { openDb } from '../src/db.js';
import { seedNetwork } from '../src/seed.js';
import { bold, heading, printEvent } from './print.js';

const choice = process.argv[2];
const names = choice === 'all' ? Object.keys(ATTACKS) : [choice];

if (!names.every((name) => Object.hasOwn(ATTACKS, name ?? ''))) {
  console.log('Usage: npm run attack -- <name>\n');
  for (const [name, { pitch }] of Object.entries(ATTACKS)) console.log(`  ${name.padEnd(14)} ${pitch}`);
  console.log(`  ${'all'.padEnd(14)} Run every scenario, each on its own fresh network.`);
  process.exit(1);
}

for (const name of names) {
  const db = openDb(':memory:');
  seedNetwork(db);
  heading(`SCENARIO: ${ATTACKS[name].title}`);
  const stop = subscribe((event) => printEvent(db, event));
  const report = await runAttack(db, name, { delays: { stepMs: 0, workMs: 0 } });
  stop();
  printReportCard(report);
  if (!report.defended) process.exitCode = 1;
}

function printReportCard({ title, defended, verdict, steps, reputation, limits }) {
  heading(`REPORT CARD: ${title}`);
  console.log(`${styleText(['bold', defended ? 'green' : 'red'], verdict)}\n`);
  const labels = {
    stopped: styleText('green', 'STOPPED'),
    worked: styleText('green', 'WORKED'),
    through: styleText('red', 'GOT THROUGH'),
    failed: styleText('red', 'FAILED'),
    setup: styleText('gray', 'SETUP'),
  };
  steps.forEach(({ tried, response, outcome }, i) => {
    console.log(`${i + 1}. ${bold('Tried:')}    ${tried}`);
    console.log(`   ${bold('Response:')} ${response}  [${labels[outcome]}]\n`);
  });
  console.log(bold('Reputation'));
  for (const { name, role, before, after, note } of reputation) {
    const change = before === null ? 'no score' : before === after ? `${before}, unchanged` : `${before} → ${after}`;
    console.log(`  ${name.padEnd(12)} ${change.padEnd(18)} ${role}. ${note}`);
  }
  console.log(`\n${bold('Honest limits')}`);
  for (const limit of limits) console.log(`  - ${limit}`);
}
