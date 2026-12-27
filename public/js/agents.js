// The agent roster: trust, status, and the kill switch for each agent.

import { badge, el } from './dom.js';

const ROLES = [
  { capability: 'coordination', title: 'Lead' },
  { capability: 'grading', title: 'Graders' },
  { capability: 'analysis', title: 'Analysts' },
];

const STATUS = {
  active: { tone: 'good', icon: '●', label: 'Active' },
  paused: { tone: 'serious', icon: '⏸', label: 'Paused' },
  killed: { tone: 'critical', icon: '■', label: 'Killed' },
};

export const statusBadge = (status) => badge(STATUS[status]);

export function renderAgents({ agents }, actions) {
  const groups = ROLES.map(({ capability, title }) => ({
    title,
    members: agents.filter((agent) => capability in agent.capabilities),
  }));
  const others = agents.filter((agent) => !ROLES.some(({ capability }) => capability in agent.capabilities));
  return [...groups, { title: 'Others', members: others }]
    .filter(({ members }) => members.length > 0)
    .map(({ title, members }) =>
      el('div', { class: 'agent-group' }, el('h3', {}, title), members.map((agent) => agentCard(agent, actions))),
    );
}

function agentCard(agent, actions) {
  const { id, name, owner, status, trust } = agent;
  const control = (label, nextStatus, style) =>
    el(
      'button',
      {
        type: 'button',
        class: `button small ${style}`,
        'data-key': `${id}-${nextStatus}`,
        'aria-label': `${label} ${name}`,
        onclick: () => actions.setStatus(id, nextStatus),
      },
      label,
    );

  return el(
    'article',
    { class: `agent ${status}` },
    el(
      'button',
      { type: 'button', class: 'agent-open', 'data-key': `${id}-open`, onclick: () => actions.openProfile(id) },
      el('span', { class: 'agent-heading' }, el('strong', {}, name), statusBadge(status)),
      el('span', { class: 'muted' }, owner.name),
      el(
        'span',
        { class: 'trust-line' },
        el('span', { class: 'meter', 'aria-hidden': 'true' }, el('span', { style: `width: ${trust}%` })),
        el('span', { class: 'trust-value' }, `Trust ${trust}`),
        el('span', { class: 'why' }, 'Why?'),
      ),
    ),
    el(
      'div',
      { class: 'agent-controls' },
      status !== 'active' && control('Resume', 'active', 'primary'),
      status === 'active' && control('Pause', 'paused', ''),
      status !== 'killed' && control('Kill', 'killed', 'danger-quiet'),
    ),
  );
}
