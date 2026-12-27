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
  console.log(`  ${'all'.padEnd(14)} Run all three, each on its own fresh network.`);
  process.exit(1);
}

for (const name of names) {
  const db = openDb(':memory:');
  seedNetwork(db);
  heading(`ATTACK: ${ATTACKS[name].title}`);
  const stop = subscribe((event) => printEvent(db, event));
  const report = await runAttack(db, name, { delays: { stepMs: 0, workMs: 0 } });
  stop();
  printReportCard(report);
  if (!report.defended) process.exitCode = 1;
}

function printReportCard({ title, defended, steps, reputation, limits }) {
  const verdict = defended ? styleText(['bold', 'green'], 'THE NETWORK HELD') : styleText(['bold', 'red'], 'THE ATTACK GOT THROUGH');
  heading(`REPORT CARD: ${title}`);
  console.log(`${verdict}\n`);
  const labels = { stopped: styleText('green', 'STOPPED'), through: styleText('red', 'GOT THROUGH'), setup: styleText('gray', 'SETUP') };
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
