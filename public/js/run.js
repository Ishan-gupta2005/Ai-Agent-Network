// The current task, step by step: what is happening now, who was hired for each part,
// who was stopped, and who replaced them.

import { badge, el } from './dom.js';

const PARTS = [
  { capability: 'grading', title: 'Grade the answer sheets', worker: 'grader', doing: 'grading the answer sheets' },
  { capability: 'analysis', title: 'Analyse the results', worker: 'analyst', doing: 'looking for weak topics' },
];

const STEPS = ['Hire grader', 'Grade', 'Check grades', 'Hire analyst', 'Analyse', 'Check analysis', 'Publish'];

const ATTEMPT = {
  offered: { tone: 'neutral', icon: '→', label: 'Offer sent' },
  accepted: { tone: 'info', icon: '●', label: 'Working' },
  submitted: { tone: 'info', icon: '⌕', label: 'Being checked' },
  completed: { tone: 'good', icon: '✓', label: 'Approved' },
  rejected: { tone: 'critical', icon: '✕', label: 'Bad work, rejected' },
  cancelled: { tone: 'critical', icon: '✕', label: 'Blocked by the gate' },
  unavailable: { tone: 'serious', icon: '⏸', label: 'Stopped before hiring' },
  stopped: { tone: 'serious', icon: '■', label: 'Task stopped' },
};

const DONE = ['completed', 'rejected', 'cancelled', 'unavailable'];

export function renderRun(state, events, actions) {
  const { task, agents } = state;
  if (!task) return emptyState();

  const run = {
    task,
    actions,
    events: eventsOf(task, events),
    agentOf: (id) => agents.find((agent) => agent.id === id),
  };
  const parts = PARTS.map((part) => ({ ...part, attempts: attemptsFor(run, part.capability) }));

  return el(
    'div',
    { class: 'card run' },
    el('p', { class: 'muted' }, task.title),
    headline(run, parts),
    stepper(task, parts),
    stopReason(run),
    el('div', { class: 'parts' }, parts.map((part) => renderPart(run, part))),
  );
}

function emptyState() {
  return el(
    'div',
    { class: 'card run' },
    el('p', { class: 'headline' }, 'No task has run yet'),
    el(
      'p',
      {},
      'Press Run task. Orion will find a grader and an analyst by itself, check their work, and publish a class report. ',
      'While an agent is working, pause it and watch Orion hire a replacement.',
    ),
  );
}

/** Only this task's events: everything from its start onwards. */
function eventsOf(task, events) {
  const start = events.findIndex((event) => event.type === 'task.started' && event.detail.taskId === task.id);
  return start === -1 ? [] : events.slice(start);
}

/** Everyone the lead tried for one part of the task, in order. */
function attemptsFor({ task, events, agentOf }, capability) {
  const hired = task.contracts
    .filter((contract) => contract.capability === capability)
    .map((contract) => {
      const unfinished = task.status !== 'running' && !DONE.includes(contract.status);
      const latest = events.findLast(
        (event) => event.type.startsWith('contract.') && event.detail.contractId === contract.id,
      );
      return {
        agent: agentOf(contract.workerId),
        status: unfinished ? 'stopped' : contract.status,
        reached: contract.status,
        note: latest?.reasoning,
      };
    });
  // Partners stopped after discovery chose them, but before a contract existed.
  const missed = events
    .filter((event) => event.type === 'gate.rejected' && event.detail.reason === 'recipient_unavailable')
    .map((event) => ({ agent: agentOf(event.detail.recipient), status: 'unavailable', note: event.reasoning }))
    .filter(({ agent }) => agent && capability in agent.capabilities);
  return [...missed, ...hired];
}

// ---- Headline: one sentence on what is happening right now ----

function headline({ task, agentOf }, parts) {
  const lead = agentOf(task.leadId).name;
  const show = (tone, text) => el('p', { class: `headline ${tone}`, role: 'status' }, text);

  if (task.status === 'completed') {
    const replaced = parts.flatMap((part) => part.attempts).filter((attempt) => attempt.status !== 'completed');
    const recovery = replaced.length > 0 ? `, after replacing ${replaced.map((a) => a.agent.name).join(' and ')}` : '';
    return show('good', `Report published${recovery}`);
  }
  if (task.status === 'halted') return show('critical', 'Task halted. No report was published');
  if (task.status === 'failed') return show('critical', 'Task failed. No report was published');

  const part = parts.find(({ attempts }) => attempts.at(-1)?.status !== 'completed');
  if (!part) return show('', `${lead} is publishing the report`);

  const last = part.attempts.at(-1);
  if (!last) return show('', `${lead} is choosing the best ${part.worker}`);
  const { name, status } = last.agent;
  if (last.status === 'offered') return show('', `${lead} offered the work to ${name}`);
  if (last.status === 'submitted') return show('', `${lead} is checking ${name}'s work`);
  if (last.status === 'accepted') {
    return status === 'active'
      ? show('', `${name} is ${part.doing}`)
      : show('serious', `You ${status} ${name}. The gate will refuse its result`);
  }
  const problem = last.status === 'rejected' ? `${name} returned bad work` : `${name} was blocked`;
  return show('critical', `${problem}. ${lead} is hiring the next best ${part.worker}`);
}

/** The audit trail's own explanation of why the task stopped. */
function stopReason({ task, events }) {
  const stop = events.findLast((event) => event.type === `task.${task.status}`);
  return ['halted', 'failed'].includes(task.status) && stop ? el('p', { class: 'stop-reason' }, stop.reasoning) : null;
}

// ---- Stepper ----

function stepper(task, parts) {
  const progress = parts.map(({ attempts }) => {
    return { accepted: 1, submitted: 2, completed: 3 }[attempts.at(-1)?.reached] ?? 0;
  });
  let current = progress[0] < 3 ? progress[0] : 3 + progress[1];
  if (task.status === 'completed') current = STEPS.length;

  return el(
    'ol',
    { class: 'stepper' },
    STEPS.map((label, i) => {
      const isCurrent = i === current;
      const stopped = isCurrent && task.status !== 'running';
      const name = i < current ? 'done' : stopped ? 'stopped' : isCurrent ? 'current' : 'todo';
      return el(
        'li',
        { class: name, 'aria-current': isCurrent && 'step' },
        el('span', { class: 'step-dot', 'aria-hidden': 'true' }, { done: '✓', stopped: '■' }[name] ?? i + 1),
        label,
      );
    }),
  );
}

// ---- One part of the task, with every agent tried for it ----

function renderPart(run, part) {
  return el(
    'section',
    { class: 'part' },
    el('h3', {}, part.title),
    part.attempts.length === 0 && el('p', { class: 'muted' }, `No ${part.worker} hired yet.`),
    part.attempts.map((attempt, i) => [
      i > 0 && el('p', { class: 'replaced' }, `↻ Reassigned to ${attempt.agent.name}`),
      attemptCard(run, attempt),
    ]).flat(),
    shortlist(run, part.capability),
  );
}

function attemptCard({ actions }, { agent, status, note }) {
  const canPause = ['offered', 'accepted'].includes(status) && agent.status === 'active';
  const waiting = status === 'accepted' && agent.status !== 'active';
  const look = waiting ? { tone: 'serious', icon: '⏸', label: `${agent.status === 'killed' ? 'Killed' : 'Paused'} by you` } : ATTEMPT[status];

  return el(
    'div',
    { class: `attempt ${look.tone}` },
    el('div', { class: 'attempt-heading' }, el('strong', {}, agent.name), badge(look)),
    status === 'accepted' && !waiting && el('div', { class: 'busy', 'aria-hidden': 'true' }),
    note && el('p', {}, note),
    canPause &&
      el(
        'button',
        {
          type: 'button',
          class: 'button pause-now',
          'data-key': 'pause-now',
          onclick: () => actions.setStatus(agent.id, 'paused'),
        },
        `Pause ${agent.name} now`,
      ),
  );
}

/** The latest discovery ranking: who was considered, and why each one was or was not chosen. */
function shortlist({ events }, capability) {
  const ranking = events.findLast(
    (event) => event.type === 'discovery.ranked' && event.detail.capability === capability,
  );
  if (!ranking) return null;
  return el(
    'div',
    { class: 'shortlist' },
    el('h4', {}, 'How the choice was made'),
    el(
      'ul',
      {},
      ranking.detail.candidates.map((candidate, i) => {
        const { name, score, trust, fit, eligible, blockers, trialVoucher } = candidate;
        const trial = trialVoucher ? `trial job, vouched for by ${trialVoucher}, ` : '';
        return el(
          'li',
          { class: eligible ? '' : 'out' },
          rankPill(eligible, i),
          el('strong', {}, name),
          el('span', {}, eligible ? `${trial}match ${score} (trust ${trust}, skill ${fit})` : blockers.join('; ')),
        );
      }),
    ),
  );
}

function rankPill(eligible, position) {
  if (!eligible) return el('span', { class: 'pill out' }, 'RULED OUT');
  if (position === 0) return el('span', { class: 'pill chosen' }, 'CHOSEN');
  return el('span', { class: 'pill' }, position === 1 ? 'RUNNER-UP' : 'ELIGIBLE');
}
