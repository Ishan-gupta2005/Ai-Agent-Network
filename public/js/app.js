// Dashboard entry point. The server owns all state. Every audit event that arrives on
// the live stream is shown in the feed and triggers a refresh of everything else.

import { get, post } from './api.js';
import { update } from './dom.js';
import { renderAgents } from './agents.js';
import { renderAttacks } from './attacks.js';
import { renderFeed } from './feed.js';
import { openInspector } from './inspector.js';
import { openProfile, refreshProfile } from './profile.js';
import { renderReport } from './report.js';
import { renderRun } from './run.js';

const MAX_EVENTS = 400;
const byId = (id) => document.getElementById(id);

let state = null; // the latest /state from the server
let events = []; // audit events, oldest first
let connected = false;
let pointerDown = false;
let lastTaskStatus = null;

// ---- Human controls ----

const actions = {
  runTask: () => send('/tasks/quiz-report'),
  runAttack: (name) => send(`/attacks/${name}`),
  setStatus: (agentId, status) => send(`/agents/${agentId}/status`, { status }),
  kill: ({ id, name }) => {
    const sure = confirm(`Kill ${name}?\n\nThis revokes its key for good. To stop it for now, use Pause.`);
    if (sure) actions.setStatus(id, 'killed');
  },
  toggleHalt: () => send('/network/halt', { halted: !state.halted }),
  openProfile,
  inspect: openInspector,
};

async function send(path, body) {
  try {
    await post(path, body);
    showNotice(null);
    await refresh();
  } catch (error) {
    showNotice(error.message);
  }
}

function showNotice(message) {
  byId('notice').hidden = !message;
  byId('notice').textContent = message ?? '';
}

byId('run-task').addEventListener('click', actions.runTask);
byId('halt-network').addEventListener('click', actions.toggleHalt);
byId('feed-filter').addEventListener('change', render);

// ---- Rendering ----

function render() {
  // Replacing a button between press and release would swallow the click, so wait.
  if (!state || pointerDown) return;
  const { halted, agents, task } = state;
  const running = task?.status === 'running';
  const busy = running || halted || state.runningAttack !== null;

  const status = byId('network-status');
  status.className = `network-status ${!connected ? 'offline' : halted ? 'halted' : 'live'}`;
  status.textContent = !connected ? 'Reconnecting to the server' : halted ? 'Halted: every agent is blocked' : 'Live';

  byId('run-task').disabled = busy;
  byId('run-task').textContent = running ? 'Task running' : 'Run task';
  byId('halt-network').textContent = halted ? 'Resume network' : 'Halt everything';
  byId('halt-network').className = `button ${halted ? 'primary' : 'danger'}`;

  update(byId('agents'), renderAgents(state, actions));
  update(byId('attacks'), renderAttacks(state, events, busy, actions));
  update(byId('run'), renderRun(state, events, actions));
  update(byId('report'), renderReport(task?.report));
  update(byId('feed'), renderFeed(events, agents, byId('feed-filter').value, actions));

  // Bring the report into view at the moment it is published, not on every page load.
  // During an attack the report card matters more, so stay at the top.
  if (lastTaskStatus === 'running' && task?.status === 'completed' && !wasAttack(task)) {
    byId('report').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  lastTaskStatus = task?.status ?? null;
}

/** Was this task part of an attack? Then the latest event before it started one. */
function wasAttack(task) {
  const start = events.findIndex((event) => event.type === 'task.started' && event.detail.taskId === task.id);
  const previous = events.slice(0, start).findLast((event) => /^(attack|task)\./.test(event.type));
  return previous?.type === 'attack.started';
}

addEventListener('pointerdown', () => (pointerDown = true));
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, () => {
    pointerDown = false;
    setTimeout(render); // after the click event has been delivered
  });
}

// ---- Live updates ----

async function refresh() {
  state = await get('/state');
  render();
  refreshProfile();
}

let refreshTimer = null;
function refreshSoon() {
  // Events arrive in bursts, so one refresh covers the whole burst.
  refreshTimer ??= setTimeout(() => {
    refreshTimer = null;
    refresh().catch(() => {}); // if the server is down, the stream's error handler reports it
  }, 60);
}

const stream = new EventSource('/api/events/stream');
stream.onopen = () => {
  connected = true;
  refreshSoon();
};
stream.onerror = () => {
  connected = false;
  render();
};
stream.onmessage = ({ data }) => {
  events = [...events, JSON.parse(data)].slice(-MAX_EVENTS);
  refreshSoon();
};
