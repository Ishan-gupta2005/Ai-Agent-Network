// The Attack Lab and Vouching tabs: buttons that start a scenario, the task it runs,
// and its report card.

import { badge, el } from './dom.js';
import { renderRun } from './run.js';

const OUTCOMES = {
  stopped: { tone: 'good', icon: '✓', label: 'Stopped' },
  worked: { tone: 'good', icon: '✓', label: 'Worked' },
  through: { tone: 'critical', icon: '✕', label: 'Got through' },
  failed: { tone: 'critical', icon: '✕', label: 'Failed' },
  setup: { tone: 'neutral', icon: '→', label: 'Setup' },
};

const VOUCH_STATUS = {
  'on trial': { tone: 'info', icon: '●', label: 'On trial' },
  'proved itself': { tone: 'good', icon: '✓', label: 'Proved itself' },
  betrayed: { tone: 'critical', icon: '✕', label: 'Betrayed' },
};

/** `group` is 'attack' or 'vouching'. */
export function renderScenarios(group, state, events, busy, actions) {
  const { scenarios, runningScenario, task } = state;
  const mine = scenarios.filter((scenario) => scenario.group === group);
  const running = mine.some(({ name }) => name === runningScenario);
  return [
    el('div', { class: `scenario-buttons ${group}` }, mine.map((scenario) => scenarioButton(scenario, state, busy, actions))),
    running && task?.status === 'running' && renderRun(state, events, actions),
    !running && reportCard(latestReport(group, events), actions),
  ];
}

function scenarioButton({ name, title, pitch }, { runningScenario }, busy, actions) {
  const running = runningScenario === name;
  return el(
    'button',
    {
      type: 'button',
      class: `scenario-button ${running ? 'running' : ''}`,
      'data-key': `scenario-${name}`,
      disabled: busy,
      onclick: () => actions.runScenario(name),
    },
    el('strong', {}, running ? `${title}: running` : title),
    el('span', { class: 'muted' }, pitch),
  );
}

export function renderVouchRules() {
  return el(
    'p',
    { class: 'intro' },
    'Newcomers start with too little trust to be hired, which stops fake accounts but also locks out honest ones. ',
    'A trusted agent can vouch for a newcomer: it gets a small boost and one trial job. ',
    el('strong', {}, 'If the newcomer cheats, both lose trust.'),
  );
}

export function renderVouches({ vouches }) {
  if (vouches.length === 0) return null;
  return el(
    'div',
    { class: 'card vouches' },
    el('h3', {}, 'Vouches on record'),
    el(
      'table',
      {},
      headings('Voucher', 'Newcomer', 'Result'),
      el(
        'tbody',
        {},
        vouches.map(({ voucher, newcomer, status }) =>
          el('tr', {}, el('td', {}, voucher.name), el('td', {}, newcomer.name), el('td', {}, badge(VOUCH_STATUS[status]))),
        ),
      ),
    ),
  );
}

function latestReport(group, events) {
  return events.findLast((event) => event.type === 'attack.finished' && event.detail.group === group)?.detail.report;
}

function reportCard(report, actions) {
  if (!report) return null;
  const { title, defended, verdict, steps, reputation, limits } = report;
  return el(
    'article',
    { class: 'card report-card' },
    el('p', { class: 'muted' }, `Report: ${title}`),
    el(
      'p',
      { class: `headline ${defended ? 'good' : 'critical'}`, role: 'status' },
      verdict,
    ),
    el(
      'table',
      {},
      headings('What was tried', 'How the network responded'),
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
