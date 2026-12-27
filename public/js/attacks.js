// The attack buttons, and the report card of the latest attack.

import { badge, el } from './dom.js';

const OUTCOMES = {
  stopped: { tone: 'good', icon: '✓', label: 'Stopped' },
  through: { tone: 'critical', icon: '✕', label: 'Got through' },
  setup: { tone: 'neutral', icon: '→', label: 'Setup' },
};

export function renderAttacks({ attacks, runningAttack }, events, busy, actions) {
  return [
    el(
      'div',
      { class: 'attack-buttons' },
      attacks.map(({ name, title, pitch }) =>
        el(
          'button',
          {
            type: 'button',
            class: `attack-button ${runningAttack === name ? 'running' : ''}`,
            'data-key': `attack-${name}`,
            disabled: busy,
            onclick: () => actions.runAttack(name),
          },
          el('strong', {}, runningAttack === name ? `${title}: running, watch the task below` : title),
          el('span', { class: 'muted' }, pitch),
        ),
      ),
    ),
    reportCard(latestReport(events), actions),
  ];
}

/** The last finished attack, unless something newer has started since. */
function latestReport(events) {
  const last = events.findLast((event) => ['attack.started', 'attack.finished', 'task.started'].includes(event.type));
  return last?.type === 'attack.finished' ? last.detail.report : null;
}

function reportCard(report, actions) {
  if (!report) return null;
  const { title, defended, steps, reputation, limits } = report;
  return el(
    'article',
    { class: 'card report-card' },
    el('p', { class: 'muted' }, `Attack report: ${title}`),
    el(
      'p',
      { class: `headline ${defended ? 'good' : 'critical'}`, role: 'status' },
      defended ? 'The network held' : 'The attack got through',
    ),
    el(
      'table',
      {},
      headings('What the bad agent tried', 'How the network responded'),
      el('tbody', {}, steps.map((step) => stepRow(step, actions))),
    ),
    el('h3', {}, 'Reputation'),
    el(
      'table',
      { class: 'reputation' },
      headings('Agent', 'Before', 'After', 'Why'),
      el('tbody', {}, reputation.map(reputationRow)),
    ),
    el('h3', {}, 'Honest limits'),
    el('ul', {}, limits.map((limit) => el('li', {}, limit))),
  );
}

function headings(...labels) {
  return el('thead', {}, el('tr', {}, labels.map((label) => el('th', { scope: 'col' }, label))));
}

function stepRow({ tried, response, outcome, seq }, actions) {
  return el(
    'tr',
    {},
    el('td', {}, tried),
    el(
      'td',
      {},
      badge(OUTCOMES[outcome]),
      el('div', {}, response),
      seq &&
        el(
          'button',
          { type: 'button', class: 'link', 'data-key': `step-${seq}`, onclick: () => actions.inspect(seq) },
          'Inspect signed message',
        ),
    ),
  );
}

function reputationRow({ name, role, before, after, note }) {
  const change = before === null ? '' : after < before ? '▼ ' : after > before ? '▲ ' : '';
  return el(
    'tr',
    {},
    el('td', {}, el('strong', {}, name)),
    el('td', {}, String(before ?? 'none')),
    el('td', {}, `${change}${after ?? 'none'}`),
    el('td', {}, `${role}. ${note}`),
  );
}
