// The gate strip: a small live picture of the latest message on its way through the gate.
// Accepted messages pass through in green; refused ones stop at the gate in red.

import { speakerOf } from './feed.js';

const STEP_MS = 450; // how long each message is shown when several arrive at once
const MAX_WAITING = 8;

const REASONS = {
  bad_signature: 'Forged signature',
  replay: 'Replayed message',
  agent_paused: 'Sender is paused',
  key_revoked: 'Key is revoked',
  network_halted: 'Network is halted',
  no_contract: 'No such contract',
  recipient_unavailable: 'Receiver is stopped',
};

const strip = document.getElementById('gate-strip');
strip.innerHTML = `
  <svg viewBox="0 0 760 64" preserveAspectRatio="xMidYMid meet">
    <g class="flow">
      <line class="wire in" x1="191" y1="32" x2="306" y2="32" />
      <path class="head in" d="M306 26 l10 6 l-10 6 z" />
      <line class="wire" x1="443" y1="32" x2="558" y2="32" />
      <path class="head" d="M558 26 l10 6 l-10 6 z" />
      <circle class="dot" cx="200" cy="32" r="6" />
      <rect class="node" x="1" y="10" width="190" height="44" rx="6" />
      <rect class="gate" x="318" y="6" width="124" height="52" rx="6" />
      <rect class="node" x="569" y="10" width="190" height="44" rx="6" />
      <text data-text="from" x="96" y="37"></text>
      <text data-text="fromNote" class="sub" x="96" y="46"></text>
      <text x="380" y="28">THE GATE</text>
      <text data-text="verdict" class="sub" x="380" y="45"></text>
      <text data-text="to" x="664" y="37"></text>
    </g>
  </svg>`;

const flow = strip.querySelector('.flow');
let waiting = [];
let timer = null;

show({ className: '', from: 'Sender', to: 'Receiver', verdict: 'Waiting for a message' });

/** Queue a gate decision. `nameOf` turns an agent id into a name when its turn comes. */
export function showGateDecision(event, nameOf) {
  waiting.push({ event, nameOf });
  // In a burst, drop routine messages first so that a blocked one is never skipped.
  if (waiting.length > MAX_WAITING) {
    const routine = waiting.findIndex((item) => item.event.type === 'gate.accepted');
    waiting.splice(Math.max(routine, 0), 1);
  }
  timer ??= setTimeout(playNext, 120); // a moment for the names of new agents to load
}

export function clearGateStrip() {
  waiting = [];
  show({ className: '', from: 'Sender', to: 'Receiver', verdict: 'Waiting for a message' });
}

function playNext() {
  const next = waiting.shift();
  timer = next ? setTimeout(playNext, STEP_MS) : null;
  if (!next) return;

  const { event, nameOf } = next;
  const { type, detail } = event;
  const { name, note } = speakerOf(event, nameOf);
  const accepted = type === 'gate.accepted';
  show({
    className: accepted ? 'accepted' : 'rejected',
    from: name,
    fromNote: note,
    to: detail.to ? nameOf(detail.to) : 'Network',
    verdict: accepted ? `✓ ${detail.messageType}` : `✕ ${REASONS[detail.reason] ?? detail.reason.replaceAll('_', ' ')}`,
  });
}

function show({ className, from, fromNote = null, to, verdict }) {
  const texts = { from, fromNote: fromNote ?? '', to, verdict };
  for (const [name, value] of Object.entries(texts)) {
    flow.querySelector(`[data-text="${name}"]`).textContent = value;
  }
  flow.querySelector('[data-text="from"]').setAttribute('y', fromNote ? 30 : 37);
  flow.setAttribute('class', 'flow');
  flow.getBoundingClientRect(); // forces a style update, so the same animation can run again
  flow.setAttribute('class', `flow ${className}`);
}
