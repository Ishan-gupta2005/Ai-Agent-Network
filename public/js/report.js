// The finished class report.

import { el } from './dom.js';

export function renderReport(report) {
  if (!report) return null;
  const { title, team, classPercent, weakTopicBelowPercent, questionCount, scores, topics, needHelp, plan } = report;
  const weakCount = topics.filter((topic) => topic.weak).length;

  return el(
    'article',
    { class: 'card report' },
    el('h2', {}, title),
    el('p', { class: 'muted' }, `Graded by ${team.grader}, analysed by ${team.analyst}, checked and published by ${team.lead}. Synthetic data.`),
    el(
      'dl',
      { class: 'figures' },
      figure('Class average', `${classPercent}%`, 'hero'),
      figure('Students', scores.length),
      figure('Weak topics', weakCount),
      figure('Need help', needHelp.length),
    ),
    el('h3', {}, 'Correct answers by topic'),
    topicChart(topics, weakTopicBelowPercent),
    el('h3', {}, 'Students who need help'),
    needHelp.length === 0
      ? el('p', {}, 'Nobody is below the line.')
      : table(['Student', 'Score', 'Practise first'], needHelp.map((s) => [s.studentId, `${s.percent}%`, s.focusTopic])),
    el('h3', {}, 'Suggested plan'),
    el('ul', { class: 'plan' }, plan.map((step) => el('li', {}, step))),
    el(
      'details',
      {},
      el('summary', {}, `All ${scores.length} scores`),
      table(['Student', `Score out of ${questionCount}`], scores.map((s) => [s.studentId, s.total])),
    ),
  );
}

function figure(label, value, style = '') {
  return el('div', { class: style }, el('dt', {}, label), el('dd', {}, value));
}

/** One bar per topic, with a dashed line at the "weak" threshold. */
function topicChart(topics, threshold) {
  return el(
    'div',
    { class: 'chart', style: `--threshold: ${threshold / 100}` },
    topics.map(({ topic, percent, weak }) =>
      el(
        'div',
        { class: 'bar-row', title: `${topic}: ${percent}% of answers were correct (weak is below ${threshold}%)` },
        el('span', { class: 'bar-label' }, topic, weak && el('span', { class: 'weak' }, '⚠ Weak')),
        el('span', { class: 'bar-track' }, el('span', { class: 'bar', style: `width: ${percent}%` })),
        el('span', { class: 'bar-value' }, `${percent}%`),
      ),
    ),
    el('div', { class: 'threshold-label' }, el('span', {}, `Weak below ${threshold}%`)),
  );
}

function table(headings, rows) {
  return el(
    'table',
    {},
    el('thead', {}, el('tr', {}, headings.map((heading) => el('th', { scope: 'col' }, heading)))),
    el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((cell) => el('td', {}, cell))))),
  );
}
