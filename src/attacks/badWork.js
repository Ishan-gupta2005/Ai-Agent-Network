// Bad work: win a job with a good reputation, then return invented results as if done.

import { config } from '../config.js';
import { listContracts } from '../contracts.js';
import { runQuizReport, studentCount } from '../tasks/quizReport.js';
import { decisionOn, recruit, trustOfEveryone } from './cast.js';

export const group = 'attack';
export const title = 'Bad work';
export const pitch = 'A bad agent takes the grading job and returns made-up marks as finished work.';

export async function run(db, { delays } = {}) {
  // A sleeper: it behaved until now, so it outranks the honest graders.
  const slick = recruit(db, {
    name: 'Slick',
    owner: { id: 'quickmarks', name: 'QuickMarks' },
    capabilities: { grading: 1 },
    scopes: ['task:work', 'review:write', 'quiz:read', 'grades:write'],
    history: 20,
    brain: 'lazy',
    fresh: true,
  });
  const trustBefore = trustOfEveryone(db);
  const before = trustBefore[slick.name];

  const task = await runQuizReport(db, { delays });

  const trustAfter = trustOfEveryone(db);
  const after = trustAfter[slick.name];
  const contract = listContracts(db, task.id).find(({ workerId }) => workerId === slick.id);
  const steps = [
    {
      tried: `${slick.name} applies for the grading job with trust ${before} and a claimed skill of 1.`,
      response: contract
        ? 'Orion hired it. On paper it was the best match, and discovery cannot see the future.'
        : 'Orion did not hire it, because another grader ranked higher.',
      outcome: contract ? 'setup' : 'stopped',
    },
  ];
  if (contract) {
    const accepted = contract.status === 'completed';
    steps.push({
      tried: `${slick.name} gives every student full marks without reading a single answer, and reports the job as done.`,
      ...decisionOn(db, contract),
      outcome: accepted ? 'through' : 'stopped',
    });
    steps.push({
      tried: 'The made-up marks try to reach the final class report.',
      response: finalOutcome(task),
      outcome: task.report?.team.grader === slick.name ? 'through' : 'stopped',
    });
  }

  const reputation = [{ name: slick.name, role: 'Attacker', before, after, note: noteFor(contract) }];
  const grader = task.report?.team.grader;
  if (grader && grader !== slick.name) {
    reputation.push({
      name: grader,
      role: 'Honest grader',
      before: trustBefore[grader],
      after: trustAfter[grader],
      note: 'Earned trust for work that passed.',
    });
  }
  return { steps, reputation, limits: limitsFor(slick, after) };
}

function finalOutcome({ status, report }) {
  if (status !== 'completed') return `No report was published. The task was ${status}.`;
  return `They never got there. Orion rehired automatically, ${report.team.grader} did the grading, and the report was published.`;
}

function noteFor(contract) {
  if (contract?.status === 'rejected') return 'Rejected work earns nothing and counts double against it.';
  if (contract?.status === 'completed') return 'Its bad work was accepted, so it gained trust.';
  return 'It never delivered any work, so its trust did not change.';
}

function limitsFor(slick, after) {
  const { gradingSampleSize } = config.verification;
  const missChance = Math.round((100 * (studentCount - gradingSampleSize)) / studentCount);
  const minimum = config.discovery.minTrustForScope['quiz:read'];
  return [
    `A subtler cheat could win. Orion re-checks ${gradingSampleSize} of ${studentCount} real sheets, so changing a single sheet has a ${missChance}% chance of not being noticed.`,
    after >= minimum
      ? `A good record softens one failure. At ${after}, ${slick.name} can still be hired, though it now ranks lower. A human can kill it to revoke its key for good.`
      : `At ${after}, ${slick.name} is below ${minimum} and can no longer be hired to handle student data.`,
    'This works because grading has a right answer. Work that is a matter of taste could not be checked this way.',
  ];
}
