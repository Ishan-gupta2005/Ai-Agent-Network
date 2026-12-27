// The grader's skill: mark every answer sheet against the answer key.

/** Marks for one sheet: 1 for each correct answer, 0 for wrong or blank. */
export function markSheet(questions, sheet) {
  return questions.map((question, i) => (sheet.answers[i] === question.answer ? 1 : 0));
}

export function gradeSheets({ questions, sheets }) {
  const rows = sheets.map((sheet) => {
    const marks = markSheet(questions, sheet);
    return { studentId: sheet.studentId, marks, total: marks.reduce((a, b) => a + b, 0) };
  });
  return {
    output: { rows },
    reasoning: `Marked ${rows.length} sheets on ${questions.length} questions against the answer key.`,
  };
}
