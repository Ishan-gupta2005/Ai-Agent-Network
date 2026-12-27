// `npm run demo` — two scenes on a fresh in-memory network:
//   1. Three agents produce a class report.
//   2. A human pauses the grader mid-task and the network recovers.
// Add `--fast` to skip the pauses between steps.

import { styleText } from 'node:util';
import { config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { subscribe } from '../src/audit.js';
import { getAgent, setAgentStatus } from '../src/registry.js';
import { seedNetwork } from '../src/seed.js';
import { explain } from '../src/trust.js';
import { runQuizReport } from '../src/tasks/quizReport.js';

const stepDelayMs = process.argv.includes('--fast') ? 0 : config.task.stepDelayMs;
const db = openDb(':memory:');
const agents = seedNetwork(db);
const quill = agents.find((agent) => agent.name === 'Quill');

subscribe(printEvent);

heading('SCENE 1: three agents produce a class report');
const first = await runQuizReport(db, { stepDelayMs });
printReport(first);
printTrust(explain(db, quill.id));

heading('SCENE 2: a human pauses Quill in the middle of its work');
const stopWatching = subscribe((event) => {
  if (event.type === 'contract.accepted' && event.actor === quill.id) {
    setAgentStatus(db, quill.id, 'paused', 'Human pressed the kill switch mid-task');
  }
});
const second = await runQuizReport(db, { stepDelayMs });
stopWatching();
console.log(`\nTask status: ${styleText('bold', second.status)}`);
console.log(`Grader in scene 1: ${first.report?.team.grader}. Grader in scene 2: ${second.report?.team.grader}.`);
printTrust(explain(db, quill.id));
console.log('Being paused by a human is not misconduct, so scene 2 cost Quill no trust.');

process.exitCode = first.status === 'completed' && second.status === 'completed' ? 0 : 1;

// ---- Printing ----

function heading(text) {
  console.log(`\n${styleText(['bold', 'cyan'], `=== ${text} ===`)}\n`);
}

function colorFor(type) {
  if (type === 'gate.accepted') return 'gray';
  if (/rejected|halted|failed|status_changed/.test(type)) return 'red';
  if (type === 'trust.changed') return 'yellow';
  if (type === 'discovery.ranked') return 'magenta';
  return 'green';
}

function printEvent({ seq, type, actor, reasoning, detail }) {
  // Accepted messages are routine, so they get one short line.
  const text =
    type === 'gate.accepted'
      ? `${getAgent(db, actor).name} → ${getAgent(db, detail.to ?? '')?.name ?? 'network'}: ${detail.messageType}, all checks passed`
      : reasoning;
  console.log(`${String(seq).padStart(3)}  ${styleText(colorFor(type), type.padEnd(20))} ${text}`);
}

function printReport({ status, report }) {
  console.log(`\nTask status: ${styleText('bold', status)}`);
  if (!report) return;
  const { title, team, classPercent, topics, needHelp, plan } = report;
  console.log(`\n${styleText('bold', title)}`);
  console.log(`Team: ${team.lead} (lead), ${team.grader} (grader), ${team.analyst} (analyst)`);
  console.log(`Class average: ${classPercent}%\n`);
  for (const { topic, percent, weak } of topics) {
    console.log(`  ${topic.padEnd(18)} ${'█'.repeat(Math.round(percent / 5)).padEnd(20, '░')} ${percent}%${weak ? '  weak' : ''}`);
  }
  console.log(`\nStudents who need help: ${needHelp.map((s) => `${s.studentId} (${s.percent}%)`).join(', ') || 'none'}`);
  console.log('Plan:');
  for (const step of plan) console.log(`  - ${step}`);
}

function printTrust({ name, prior, items, formula, score }) {
  console.log(`\n${styleText('bold', `Why is ${name}'s trust ${score}?`)}`);
  console.log(`  Every newcomer starts at ${prior.score}.`);
  for (const item of items) {
    const effect = `${item.effect >= 0 ? '+' : ''}${item.effect}`;
    console.log(`  ${effect.padStart(6)}  ${item.note}`);
    console.log(styleText('gray', `          weight ${item.weight}, quality ${item.quality}, decay ${item.decay}, from ${item.sourceName}`));
  }
  console.log(`  ${formula} = ${styleText('bold', String(score))}\n`);
}
