// Storage for tasks (a job a human asked for) and contracts (one subtask of it,
// agreed between two agents). The rules about who may change them are in actions.js.

import { randomUUID } from 'node:crypto';
import { getAgent } from './registry.js';
import { record } from './audit.js';

// ---- Tasks ----

export function startTask(db, { title, leadId }) {
  const id = `task_${randomUUID().slice(0, 8)}`;
  db.prepare("INSERT INTO tasks (id, title, lead_id, status, created_at) VALUES (?, ?, ?, 'running', ?)").run(
    id,
    title,
    leadId,
    Date.now(),
  );
  record(db, {
    type: 'task.started',
    reasoning: `A human asked ${getAgent(db, leadId).name} to produce: ${title}`,
    detail: { taskId: id, leadId },
  });
  return getTask(db, id);
}

export function getTask(db, id) {
  return toTask(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
}

export function getLatestTask(db) {
  return toTask(db.prepare('SELECT * FROM tasks ORDER BY rowid DESC LIMIT 1').get());
}

function toTask(row) {
  if (!row) return null;
  return { id: row.id, title: row.title, leadId: row.lead_id, status: row.status, report: parse(row.report) };
}

export function completeTask(db, id, report) {
  db.prepare("UPDATE tasks SET status = 'completed', report = ? WHERE id = ?").run(JSON.stringify(report), id);
}

/** End a task that did not finish. `status` is 'failed' or 'halted'. */
export function stopTask(db, id, status, reasoning) {
  db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run(status, id);
  record(db, { type: `task.${status}`, reasoning, detail: { taskId: id } });
}

/** Tasks run in memory, so any task still "running" when the server starts was cut off. */
export function stopInterruptedTasks(db) {
  for (const { id } of db.prepare("SELECT id FROM tasks WHERE status = 'running'").all()) {
    stopTask(db, id, 'halted', 'The server restarted while this task was running.');
  }
}

// ---- Contracts ----

export function createContract(db, { taskId, requesterId, workerId, capability, input }) {
  const id = `con_${randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO contracts (id, task_id, requester_id, worker_id, capability, status, input, created_at)
     VALUES (?, ?, ?, ?, ?, 'offered', ?, ?)`,
  ).run(id, taskId, requesterId, workerId, capability, JSON.stringify(input), Date.now());
  return getContract(db, id);
}

export function getContract(db, id) {
  const row = db.prepare('SELECT * FROM contracts WHERE id = ?').get(id);
  if (!row) return null;
  return {
    id: row.id,
    taskId: row.task_id,
    requesterId: row.requester_id,
    workerId: row.worker_id,
    capability: row.capability,
    status: row.status,
    input: parse(row.input),
    output: parse(row.output),
  };
}

/** Who was hired for a task, in order, without the bulky inputs and outputs. */
export function listContracts(db, taskId) {
  return db
    .prepare('SELECT id, worker_id AS workerId, capability, status FROM contracts WHERE task_id = ? ORDER BY rowid')
    .all(taskId);
}

export function setContractStatus(db, id, status) {
  db.prepare('UPDATE contracts SET status = ? WHERE id = ?').run(status, id);
}

export function saveOutput(db, id, output) {
  db.prepare("UPDATE contracts SET status = 'submitted', output = ? WHERE id = ?").run(JSON.stringify(output), id);
}

function parse(json) {
  return json === null ? null : JSON.parse(json);
}
