// The analyst's skill: turn marks into weak topics and a list of students who need help.

import { config } from '../config.js';

/** Class average for one topic, as a whole percent. */
export function topicPercent(topics, rows, topic) {
  const marks = rows.flatMap((row) => row.marks.filter((_, i) => topics[i] === topic));
  return percent(marks);
}

export function studentPercent(row) {
  return percent(row.marks);
}

/** Input: `topics[i]` is the topic of question i, and `rows` are the graded sheets. */
export function analyseGrades({ topics, rows }) {
  const { weakTopicBelowPercent, studentNeedsHelpBelowPercent } = config.report;
  const names = [...new Set(topics)];

  const topicResults = names
    .map((topic) => ({ topic, percent: topicPercent(topics, rows, topic) }))
    .map((result) => ({ ...result, weak: result.percent < weakTopicBelowPercent }))
    .sort((a, b) => a.percent - b.percent);

  const needHelp = rows
    .filter((row) => studentPercent(row) < studentNeedsHelpBelowPercent)
    .map((row) => ({
      studentId: row.studentId,
      percent: studentPercent(row),
      focusTopic: weakestTopic(topics, row, names),
    }))
    .sort((a, b) => a.percent - b.percent);

  const weak = topicResults.filter((result) => result.weak);
  return {
    output: { topics: topicResults, needHelp },
    reasoning: `Found ${weak.length} weak topics (${weak.map((t) => `${t.topic} ${t.percent}%`).join(', ') || 'none'}) and ${needHelp.length} students under ${studentNeedsHelpBelowPercent}%.`,
  };
}

function weakestTopic(topics, row, names) {
  const scored = names.map((topic) => ({ topic, percent: topicPercent(topics, [row], topic) }));
  return scored.reduce((worst, next) => (next.percent < worst.percent ? next : worst)).topic;
}

function percent(marks) {
  return Math.round((100 * marks.reduce((a, b) => a + b, 0)) / marks.length);
}
