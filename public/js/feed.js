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
  'vouch.given': { tone: 'info', icon: '✋', label: 'Vouch' },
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

export function renderFeed(events, agents, filter, actions) {
  const shown = events.filter(FILTERS[filter]).reverse(); // newest first
  if (shown.length === 0) return el('li', { class: 'muted' }, 'Nothing to show yet.');

  const nameOf = (id) => agents.find((agent) => agent.id === id)?.name ?? 'Network';
  return shown.map((event) => {
    const { tone } = badgeFor(event);
    return el(
      'li',
      {
        class: `event ${tone} ${event.type === 'gate.accepted' ? 'routine' : ''} ${event.envelopeSeq ? 'inspectable' : ''}`,
        // The whole row is clickable; the button inside makes it work from the keyboard too.
        onclick: event.envelopeSeq && (() => actions.inspect(event.envelopeSeq)),
      },
      el(
        'div',
        { class: 'event-meta' },
        badge(badgeFor(event)),
        el('strong', {}, speakerLabel(event, nameOf)),
        el('time', {}, new Date(event.ts).toLocaleTimeString([], { hour12: false })),
      ),
      el('p', {}, event.reasoning),
      event.envelopeSeq &&
        el('button', { type: 'button', class: 'link', 'data-key': `event-${event.seq}` }, 'Inspect signed message'),
    );
  });
}

/** Who is behind an event. A forged or copied message must not be pinned on its victim. */
export function speakerOf({ actor, detail }, nameOf) {
  if (detail.reason === 'bad_signature') {
    return { name: actor ? nameOf(actor) : 'Unknown key', note: `posing as ${nameOf(detail.claimedSender)}` };
  }
  if (detail.reason === 'replay') return { name: 'Eavesdropper', note: `copying ${nameOf(actor)}'s message` };
  return { name: nameOf(actor), note: null };
}

function speakerLabel(event, nameOf) {
  const { name, note } = speakerOf(event, nameOf);
  return note ? `${name}, ${note}` : name;
}

function badgeFor({ type, detail }) {
  if (type === 'contract.offered' && detail.reassigned) return { tone: 'warning', icon: '↻', label: 'Reassigned' };
  if (type === 'agent.status_changed') return STATUS_BADGES[detail.to];
  if (type === 'attack.started') {
    return detail.group === 'attack'
      ? { tone: 'critical', icon: '⚠', label: 'Attack' }
      : { tone: 'info', icon: '▶', label: 'Vouching' };
  }
  if (type === 'attack.finished' && detail.group === 'vouching') {
    return { tone: detail.defended ? 'good' : 'critical', icon: detail.defended ? '✓' : '✕', label: 'Vouching result' };
  }
  if (type === 'attack.finished') {
    return detail.defended
      ? { tone: 'good', icon: '✓', label: 'Attack stopped' }
      : { tone: 'critical', icon: '✕', label: 'Attack got through' };
  }
  if (type === 'trust.changed') {
    if (detail.after > detail.before) return { tone: 'neutral', icon: '▲', label: 'Trust up' };
    if (detail.after < detail.before) return { tone: 'critical', icon: '▼', label: 'Trust down' };
    return { tone: 'neutral', icon: '=', label: 'Trust same' };
  }
  return BADGES[type] ?? { tone: 'neutral', icon: '•', label: type };
}
