// How each kind of agent actually does its work. The network never sees which brain
// an agent runs; it can only judge the results.

import { brainOf } from '../keystore.js';
import { analyseGrades } from './analyst.js';
import { gradeSheets } from './grader.js';

const BRAINS = {
  honest: { grading: gradeSheets, analysis: analyseGrades },
  lazy: { grading: giveEveryoneFullMarks },
};

/** The function this agent runs when hired for `capability`. */
export function skillOf(db, agentId, capability) {
  return BRAINS[brainOf(db, agentId)][capability];
}

/** Bad work dressed up as good work: perfectly formatted, completely invented. */
function giveEveryoneFullMarks({ questions, sheets }) {
  const rows = sheets.map(({ studentId }) => ({
    studentId,
    marks: questions.map(() => 1),
    total: questions.length,
  }));
  return { output: { rows }, reasoning: `Carefully marked all ${rows.length} sheets. Great class!` };
}
