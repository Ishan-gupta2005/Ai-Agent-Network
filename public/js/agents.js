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

export function renderAgents({ agents, dataTrustMinimum }, actions) {
  const lowTrust = agents.filter((agent) => agent.trust < dataTrustMinimum);
  const trusted = agents.filter((agent) => agent.trust >= dataTrustMinimum);
  const groups = ROLES.map(({ capability, title }) => ({
    title,
    members: trusted.filter((agent) => capability in agent.capabilities),
  }));
  return [...groups, { title: `Low trust, no student data (below ${dataTrustMinimum})`, members: lowTrust }]
    .filter(({ members }) => members.length > 0)
    .map(({ title, members }) =>
      el('div', { class: 'agent-group' }, el('h3', {}, title), members.map((agent) => agentCard(agent, actions))),
    );
}

function agentCard(agent, actions) {
  const { id, name, owner, status, trust } = agent;
  const control = (label, key, style, onclick) =>
    el(
      'button',
      {
        type: 'button',
        class: `button small ${style}`,
        'data-key': `${id}-${key}`,
        'aria-label': `${label} ${name}`,
        onclick,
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
      status === 'paused' && control('Resume', 'resume', 'primary', () => actions.setStatus(id, 'active')),
      status === 'active' && control('Pause', 'pause', '', () => actions.setStatus(id, 'paused')),
      status !== 'killed' && control('Kill', 'kill', 'danger-quiet', () => actions.kill(agent)),
      status === 'killed' && el('span', { class: 'muted' }, 'Key revoked for good'),
    ),
  );
}
