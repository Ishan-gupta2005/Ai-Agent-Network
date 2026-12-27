// The live audit trail. Each event gets a color-coded badge and its plain-English reasoning.

import { badge, el } from './dom.js';

const BADGES = {
  'gate.accepted': { tone: 'good', icon: '✓', label: 'Accepted' },
  'gate.rejected': { tone: 'critical', icon: '✕', label: 'Rejected' },
  'agent.registered': { tone: 'neutral', icon: '+', label: 'Joined' },
  'network.halted': { tone: 'serious', icon: '■', label: 'Halted' },
  'network.resumed': { tone: 'good', icon: '▶', label: 'Resumed' },
  'discovery.ranked': { tone: 'neutral', icon: '⌕', label: 'Discovery' },
  'contract.offered': { tone: 'neutral', icon: '→', label: 'Offer' },
  'contract.accepted': { tone: 'neutral', icon: '→', label: 'Hired' },
  'contract.submitted': { tone: 'neutral', icon: '→', label: 'Submitted' },
  'contract.completed': { tone: 'good', icon: '✓', label: 'Approved' },
  'contract.rejected': { tone: 'critical', icon: '✕', label: 'Bad work' },
  'contract.cancelled': { tone: 'serious', icon: '■', label: 'Cancelled' },
  'review.posted': { tone: 'neutral', icon: '★', label: 'Review' },
  'task.started': { tone: 'neutral', icon: '▶', label: 'Task' },
  'task.completed': { tone: 'good', icon: '✓', label: 'Completed' },
  'task.halted': { tone: 'serious', icon: '■', label: 'Halted' },
  'task.failed': { tone: 'critical', icon: '✕', label: 'Failed' },
};

const STATUS_BADGES = {
  active: { tone: 'good', icon: '▶', label: 'Resumed' },
  paused: { tone: 'serious', icon: '⏸', label: 'Paused' },
  killed: { tone: 'critical', icon: '■', label: 'Killed' },
};

const FILTERS = {
  all: () => true,
  decisions: (event) => event.type !== 'gate.accepted',
  blocked: (event) => ['critical', 'serious'].includes(badgeFor(event).tone),
};

export function renderFeed(events, agents, filter) {
  const shown = events.filter(FILTERS[filter]).reverse(); // newest first
  if (shown.length === 0) return el('li', { class: 'muted' }, 'Nothing to show yet.');

  const nameOf = (id) => agents.find((agent) => agent.id === id)?.name ?? 'Network';
  return shown.map((event) => {
    const { tone } = badgeFor(event);
    return el(
      'li',
      { class: `event ${tone} ${event.type === 'gate.accepted' ? 'routine' : ''}` },
      el(
        'div',
        { class: 'event-meta' },
        badge(badgeFor(event)),
        el('strong', {}, nameOf(event.actor)),
        el('time', {}, new Date(event.ts).toLocaleTimeString([], { hour12: false })),
      ),
      el('p', {}, event.reasoning),
    );
  });
}

function badgeFor({ type, detail }) {
  if (type === 'contract.offered' && detail.reassigned) return { tone: 'warning', icon: '↻', label: 'Reassigned' };
  if (type === 'agent.status_changed') return STATUS_BADGES[detail.to];
  if (type === 'trust.changed') {
    if (detail.after > detail.before) return { tone: 'neutral', icon: '▲', label: 'Trust up' };
    if (detail.after < detail.before) return { tone: 'critical', icon: '▼', label: 'Trust down' };
    return { tone: 'neutral', icon: '=', label: 'Trust same' };
  }
  return BADGES[type] ?? { tone: 'neutral', icon: '•', label: type };
}
