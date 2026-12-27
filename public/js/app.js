// Dashboard entry point. The server owns all state. Every audit event that arrives on
// the live stream is shown in the feed and triggers a refresh of everything else.

import { renderAgents } from './agents.js';
import { get, post } from './api.js';
import { badge, update } from './dom.js';
import { renderFeed } from './feed.js';
import { clearGateStrip, showGateDecision } from './gateStrip.js';
import { openInspector } from './inspector.js';
import { openProfile, refreshProfile } from './profile.js';
import { renderReport } from './report.js';
import { renderRun } from './run.js';
import { renderScenarios, renderVouches, renderVouchRules } from './scenarios.js';

const MAX_EVENTS = 400;
const TABS = ['task', 'attack', 'vouching'];
const byId = (id) => document.getElementById(id);

let state = null; // the latest /state from the server
let events = []; // audit events, oldest first
let connected = false;
let pointerDown = false;
let resetting = false;
let activeTab = 'task';
let lastTaskStatus = null;

// ---- Human controls ----

const actions = {
  runTask() {
    showTab('task');
    return send('/tasks/quiz-report');
  },
  runScenario: (name) => send(`/attacks/${name}`),
  setStatus: (agentId, status) => send(`/agents/${agentId}/status`, { status }),
  kill({ id, name }) {
    const sure = confirm(`Kill ${name}?\n\nThis revokes its key for good. To stop it for now, use Pause.`);
    if (sure) actions.setStatus(id, 'killed');
  },
  toggleHalt: () => send('/network/halt', { halted: !state.halted }),
  async reset() {
    resetting = true; // a running task needs a few seconds to stop
    render();
    await send('/reset');
    resetting = false;
    render();
  },
  async verifyLog() {
    // Send the last event we saw, so the server cannot pass off a shortened or rewritten log.
    const last = events.at(-1);
    const witness = last ? `?seq=${last.seq}&hash=${last.hash}` : '';
    try {
      showAuditResult(await get(`/audit/verify${witness}`));
    } catch (error) {
      showNotice(error.message);
    }
  },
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

function showAuditResult(result) {
  if (!result) return byId('audit-result').replaceChildren();
  const { ok, count, brokenAt, problem } = result;
  const label = ok ? `Audit chain: Verified (${count} events)` : `Audit chain: BROKEN at event ${brokenAt}`;
  byId('audit-result').replaceChildren(badge({ tone: ok ? 'good' : 'critical', icon: ok ? '✓' : '✕', label }));
  showNotice(ok ? null : `The audit log was tampered with. ${problem}`);
}

function showTab(name) {
  activeTab = name;
  for (const tab of TABS) {
    byId(`tab-${tab}`).setAttribute('aria-selected', tab === name);
    byId(`panel-${tab}`).hidden = tab !== name;
  }
}

byId('run-task').addEventListener('click', actions.runTask);
byId('halt-network').addEventListener('click', actions.toggleHalt);
byId('reset-demo').addEventListener('click', actions.reset);
byId('verify-log').addEventListener('click', actions.verifyLog);
byId('feed-filter').addEventListener('change', render);
for (const tab of TABS) byId(`tab-${tab}`).addEventListener('click', () => showTab(tab));
showTab('task');

// ---- Rendering ----

function render() {
  // Replacing a button between press and release would swallow the click, so wait.
  if (!state || pointerDown) return;
  const { halted, agents, task, gate, runningScenario } = state;
  const running = task?.status === 'running';
  const busy = running || halted || resetting || runningScenario !== null;

  renderHeader({ halted, gate, running, busy });
  update(byId('agents'), renderAgents(state, actions));
  update(byId('run'), renderRun(state, events, actions));
  update(byId('report'), renderReport(task?.report));
  update(byId('panel-attack'), renderScenarios('attack', state, events, busy, actions));
  update(
    byId('panel-vouching'),
    renderVouchRules(),
    ...renderScenarios('vouching', state, events, busy, actions),
    renderVouches(state),
  );
  update(byId('feed'), renderFeed(events, agents, byId('feed-filter').value, actions));

  // Bring the report into view at the moment it is published, not on every page load.
  if (activeTab === 'task' && lastTaskStatus === 'running' && task?.status === 'completed') {
    byId('report').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  lastTaskStatus = task?.status ?? null;
}

function renderHeader({ halted, gate, running, busy }) {
  const status = byId('network-status');
  status.className = `network-status ${!connected ? 'offline' : halted ? 'halted' : 'live'}`;
  status.textContent = !connected ? 'Reconnecting' : halted ? 'Halted' : 'Live';

  byId('count-signed').textContent = gate.accepted;
  byId('count-blocked').textContent = gate.rejected;
  byId('run-task').disabled = busy;
  byId('run-task').textContent = running ? 'Task running' : 'Run task';
  byId('reset-demo').disabled = resetting;
  byId('reset-demo').textContent = resetting ? 'Resetting' : 'Reset demo';
  byId('halt-network').disabled = resetting;
  byId('halt-network').textContent = halted ? 'Resume network' : 'Halt everything';
  byId('halt-network').className = `button ${halted ? 'primary' : 'danger'}`;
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
  refreshProfile().catch(() => {}); // the open profile may belong to an agent a reset removed
}

let refreshTimer = null;
function refreshSoon() {
  // Events arrive in bursts, so one refresh covers the whole burst.
  refreshTimer ??= setTimeout(() => {
    refreshTimer = null;
    refresh().catch(() => {}); // if the server is down, the stream's error handler reports it
  }, 60);
}

const nameOf = (id) => state?.agents.find((agent) => agent.id === id)?.name ?? 'Unknown';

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
  const event = JSON.parse(data);
  events = [...events, event].slice(-MAX_EVENTS);
  const isNew = Date.now() - event.ts < 3000; // not part of the history sent on page load
  if (isNew && event.type.startsWith('gate.')) showGateDecision(event, nameOf);
  refreshSoon();
};
// The log was wiped. Whatever we remember belongs to the old one.
stream.addEventListener('reset', () => {
  events = [];
  lastTaskStatus = null;
  showAuditResult(null);
  clearGateStrip();
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
});
