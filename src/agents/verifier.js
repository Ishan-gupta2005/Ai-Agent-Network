// How the lead checks work before accepting it. Deterministic: the same work always
// gets the same verdict. Two layers:
//   1. Shape and bounds on EVERY row. Any problem fails the work outright.
//   2. Correctness on a seeded sample, plus canaries whose right answer is already known.

import { config } from '../config.js';
import { markSheet } from './grader.js';
import { studentPercent, topicPercent } from './analyst.js';

const rules = config.verification;

// ---- Grading ----

/** Fake sheets with a known grade, hidden among the real ones. */
export function makeCanaries(questions, realSheets) {
  return rules.canaries.map(({ wrongQuestions }, n) => ({
    sheet: {
      studentId: `S${String(realSheets.length + n + 1).padStart(2, '0')}`,
      answers: questions.map((q, i) => (wrongQuestions.includes(i) ? wrongAnswer(q) : q.answer)),
    },
    marks: questions.map((_, i) => (wrongQuestions.includes(i) ? 0 : 1)),
  }));
}

function wrongAnswer(question) {
  return question.answer === 'A' ? 'B' : 'A';
}

/** `sheets` are the real sheets only; the canaries must be present in the output too. */
export function verifyGrading({ questions, sheets, canaries }, output) {
  const expectedIds = [...sheets, ...canaries.map((canary) => canary.sheet)].map((sheet) => sheet.studentId);
  const problem = findGradingShapeProblem(output, expectedIds, questions.length);
  if (problem) return failShape(problem);

  const marksById = new Map(output.rows.map((row) => [row.studentId, row.marks]));
  const sampled = seededSample(sheets, rules.gradingSampleSize).map((sheet) => ({
    label: sheet.studentId,
    ok: sameMarks(marksById.get(sheet.studentId), markSheet(questions, sheet)),
  }));
  const planted = canaries.map(({ sheet, marks }) => ({
    label: `canary ${sheet.studentId}`,
    ok: sameMarks(marksById.get(sheet.studentId), marks),
  }));
  return judge(`All ${expectedIds.length} rows well-formed`, [...sampled, ...planted]);
}

function findGradingShapeProblem(output, expectedIds, questionCount) {
  if (!Array.isArray(output?.rows)) return 'there is no list of rows';
  const ids = output.rows.map((row) => row?.studentId);
  if (!sameSet(ids, expectedIds)) return 'the rows do not match the sheets one to one';
  for (const { studentId, marks, total } of output.rows) {
    const marksValid = Array.isArray(marks) && marks.length === questionCount && marks.every((m) => m === 0 || m === 1);
    if (!marksValid) return `${studentId} has marks out of bounds`;
    if (total !== marks.reduce((a, b) => a + b, 0)) return `${studentId}'s total does not add up`;
  }
  return null;
}

// ---- Analysis ----

export function verifyAnalysis({ topics, rows }, output) {
  const topicNames = [...new Set(topics)];
  const studentIds = rows.map((row) => row.studentId);
  const problem = findAnalysisShapeProblem(output, topicNames, studentIds);
  if (problem) return failShape(problem);

  const { weakTopicBelowPercent, studentNeedsHelpBelowPercent } = config.report;
  const topicChecks = seededSample(topicNames, rules.analysisTopicSample).map((name) => {
    const claimed = output.topics.find((result) => result.topic === name);
    const actual = topicPercent(topics, rows, name);
    return { label: name, ok: claimed.percent === actual && claimed.weak === actual < weakTopicBelowPercent };
  });
  const studentChecks = seededSample(rows, rules.analysisStudentSample).map((row) => {
    const flagged = output.needHelp.some((student) => student.studentId === row.studentId);
    return { label: row.studentId, ok: flagged === studentPercent(row) < studentNeedsHelpBelowPercent };
  });
  return judge(`All ${topicNames.length} topics present and in bounds`, [...topicChecks, ...studentChecks]);
}

function findAnalysisShapeProblem(output, topicNames, studentIds) {
  if (!Array.isArray(output?.topics) || !Array.isArray(output?.needHelp)) return 'topics or needHelp is missing';
  if (!sameSet(output.topics.map((t) => t?.topic), topicNames)) return 'the topics do not match the quiz';
  if (![...output.topics, ...output.needHelp].every((item) => isPercent(item?.percent))) {
    return 'a percentage is out of bounds';
  }
  const flagged = output.needHelp.map((student) => student.studentId);
  const allKnown = flagged.every((id) => studentIds.includes(id));
  if (!allKnown || new Set(flagged).size !== flagged.length) return 'needHelp lists unknown or repeated students';
  return null;
}

// ---- Shared ----

function failShape(problem) {
  return { passed: false, quality: 0, reasoning: `Failed the shape check: ${problem}.` };
}

function judge(shapeSummary, checks) {
  const wrong = checks.filter((check) => !check.ok).map((check) => check.label);
  const quality = (checks.length - wrong.length) / checks.length;
  const passed = quality >= rules.passQuality;
  const found = wrong.length === 0 ? 'all correct' : `wrong on ${wrong.join(', ')}`;
  return {
    passed,
    quality,
    reasoning: `${shapeSummary}. Re-checked ${checks.length} items myself: ${found}.`,
  };
}

/** Pick `count` items. The seed fixes the choice, so runs are reproducible. */
export function seededSample(items, count, seed = rules.sampleSeed) {
  const pool = [...items];
  let state = seed;
  const picked = [];
  while (picked.length < count && pool.length > 0) {
    state = (state * 48271) % 2147483647; // Lehmer generator
    picked.push(...pool.splice(state % pool.length, 1));
  }
  return picked;
}

function sameMarks(a, b) {
  return a.every((mark, i) => mark === b[i]);
}

function sameSet(actual, expected) {
  return actual.length === expected.length && new Set(actual).size === actual.length && actual.every((x) => expected.includes(x));
}

function isPercent(value) {
  return typeof value === 'number' && value >= 0 && value <= 100;
}
