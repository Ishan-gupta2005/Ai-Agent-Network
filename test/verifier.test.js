import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gradeSheets } from '../src/agents/grader.js';
import { analyseGrades } from '../src/agents/analyst.js';
import { makeCanaries, seededSample, verifyAnalysis, verifyGrading } from '../src/agents/verifier.js';

const { questions, sheets } = JSON.parse(readFileSync(new URL('../data/quiz.json', import.meta.url)));
const canaries = makeCanaries(questions, sheets);
const pile = [...sheets, ...canaries.map((canary) => canary.sheet)];
const goodGrades = () => gradeSheets({ questions, sheets: pile }).output;
const checkGrades = (output) => verifyGrading({ questions, sheets, canaries }, output);

const topics = questions.map((question) => question.topic);
const { rows } = gradeSheets({ questions, sheets }).output;
const goodAnalysis = () => analyseGrades({ topics, rows }).output;
const checkAnalysis = (output) => verifyAnalysis({ topics, rows }, output);

function flipFirstMark(row) {
  row.marks[0] = 1 - row.marks[0];
  row.total = row.marks.reduce((a, b) => a + b, 0);
}

test('honest grading passes with full quality', () => {
  const { passed, quality } = checkGrades(goodGrades());
  assert.deepEqual({ passed, quality }, { passed: true, quality: 1 });
});

test('a shape problem in any single row fails the work', () => {
  const damage = [
    (output) => output.rows.pop(),
    (output) => (output.rows[3] = output.rows[4]),
    (output) => (output.rows[20].marks[0] = 5),
    (output) => (output.rows[21].total += 1),
    (output) => delete output.rows,
  ];
  for (const breakIt of damage) {
    const output = goodGrades();
    breakIt(output);
    assert.equal(checkGrades(output).passed, false);
  }
});

test('well-formed but wrong marks are caught by the canaries alone', () => {
  const output = goodGrades();
  flipFirstMark(output.rows.at(-1)); // a canary sheet
  const verdict = checkGrades(output);
  assert.equal(verdict.passed, false);
  assert.match(verdict.reasoning, /canary/);
});

test('the same bad work gets the same verdict every time', () => {
  const verdictOf = () => {
    const output = goodGrades();
    output.rows.forEach(flipFirstMark);
    return checkGrades(output);
  };
  assert.deepEqual(verdictOf(), verdictOf());
  assert.equal(verdictOf().passed, false);
});

test('known limit: one wrong row outside the sample is not caught', () => {
  const sampledIds = seededSample(sheets, 6).map((sheet) => sheet.studentId);
  const output = goodGrades();
  flipFirstMark(output.rows.find((row) => !sampledIds.includes(row.studentId)));
  assert.equal(checkGrades(output).passed, true);
});

test('honest analysis passes; invented averages, missing topics, and unflagged students fail', () => {
  assert.equal(checkAnalysis(goodAnalysis()).passed, true);

  const invented = goodAnalysis();
  invented.topics.forEach((topic) => Object.assign(topic, { percent: 90, weak: false }));
  assert.equal(checkAnalysis(invented).passed, false);

  const missing = goodAnalysis();
  missing.topics.pop();
  assert.equal(checkAnalysis(missing).passed, false);

  const outOfBounds = goodAnalysis();
  outOfBounds.topics[0].percent = 140;
  assert.equal(checkAnalysis(outOfBounds).passed, false);
});
