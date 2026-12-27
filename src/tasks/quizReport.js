// The three-agent task: turn a pile of quiz sheets into a class report.
//   lead     hires partners, checks their work, writes the report
//   grader   marks the sheets
//   analyst  finds weak topics and students who need help

import { readFileSync } from 'node:fs';
import { config } from '../config.js';
import { getAgent, listAgents } from '../registry.js';
import { getTask, startTask, stopTask } from '../contracts.js';
import { act, BlockedError } from '../agents/act.js';
import { delegate, NoPartnerError } from '../agents/lead.js';
import { gradeSheets } from '../agents/grader.js';
import { analyseGrades } from '../agents/analyst.js';
import { makeCanaries, seededSample, verifyAnalysis, verifyGrading } from '../agents/verifier.js';

const quiz = JSON.parse(readFileSync(new URL('../../data/quiz.json', import.meta.url), 'utf8'));

const SKILLS = { grading: gradeSheets, analysis: analyseGrades };

/**
 * Run the whole task and return its final record: { id, status, report, ... }.
 * `overrides` maps an agent id to a replacement skill, which is how a dishonest
 * agent is simulated.
 */
export async function runQuizReport(db, { delays = config.task.delays, overrides = {} } = {}) {
  const lead = listAgents(db).find((agent) => 'coordination' in agent.capabilities);
  const task = startTask(db, { title: `Class report for "${quiz.title}"`, leadId: lead.id });
  const job = {
    db,
    taskId: task.id,
    leadId: lead.id,
    delays,
    skillFor: (agent, capability) => overrides[agent.id] ?? SKILLS[capability],
  };

  try {
    const grading = await getGrades(job);
    const analysis = await getAnalysis(job, grading.rows);
    act(db, lead.id, 'task.report', {
      taskId: task.id,
      report: buildReport(db, { lead, grading, analysis }),
      reasoning: 'Both parts passed verification.',
    });
  } catch (error) {
    if (error instanceof BlockedError) {
      stopTask(db, task.id, 'halted', `The task stopped because its lead was blocked. ${error.message}`);
    } else if (error instanceof NoPartnerError) {
      stopTask(db, task.id, 'failed', error.message);
    } else {
      stopTask(db, task.id, 'failed', `Unexpected error: ${error.message}`);
      throw error;
    }
  }
  return getTask(db, task.id);
}

async function getGrades(job) {
  const { questions, sheets } = quiz;
  const canaries = makeCanaries(questions, sheets);
  // Shuffle the pile, so a canary cannot be spotted by its position.
  const pile = [...sheets, ...canaries.map((canary) => canary.sheet)];
  const { output, workerId } = await delegate(job, {
    capability: 'grading',
    input: { questions, sheets: seededSample(pile, pile.length) },
    verify: (result) => verifyGrading({ questions, sheets, canaries }, result),
  });

  // The canaries have done their job: keep only real students, back in class order.
  const rowsById = new Map(output.rows.map((row) => [row.studentId, row]));
  return { workerId, rows: sheets.map((sheet) => rowsById.get(sheet.studentId)) };
}

async function getAnalysis(job, rows) {
  // The analyst gets topics and marks only. It has no need for the answer key.
  const input = { topics: quiz.questions.map((question) => question.topic), rows };
  const { output, workerId } = await delegate(job, {
    capability: 'analysis',
    input,
    verify: (result) => verifyAnalysis(input, result),
  });
  return { workerId, ...output };
}

function buildReport(db, { lead, grading, analysis }) {
  const totals = grading.rows.map((row) => row.total);
  const classPercent = Math.round((100 * totals.reduce((a, b) => a + b, 0)) / (totals.length * quiz.questions.length));

  return {
    title: quiz.title,
    team: {
      lead: lead.name,
      grader: getAgent(db, grading.workerId).name,
      analyst: getAgent(db, analysis.workerId).name,
    },
    classPercent,
    weakTopicBelowPercent: config.report.weakTopicBelowPercent,
    questionCount: quiz.questions.length,
    scores: grading.rows.map(({ studentId, total }) => ({ studentId, total })),
    topics: analysis.topics,
    needHelp: analysis.needHelp,
    plan: analysis.topics
      .filter((topic) => topic.weak)
      .map(({ topic, percent }) => `Reteach ${topic} to the whole class (average ${percent}%).`)
      .concat(
        analysis.needHelp.map(({ studentId, focusTopic }) => `Give ${studentId} extra practice on ${focusTopic}.`),
      ),
  };
}
