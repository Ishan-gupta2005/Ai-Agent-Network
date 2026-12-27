// What each message type does once the gate has established who sent it.
//
//   check(ctx)  rules specific to this action; returns null or a rejection
//   apply(ctx)  carries the action out; its return value goes back to the sender
//
// A contract moves: offered → accepted → submitted → completed or rejected.
// The requester may cancel it any time before the work is submitted.

import { config } from './config.js';
import { getAgent } from './registry.js';
import { record } from './audit.js';
import { assess, discover } from './discovery.js';
import { recordReview, recordVerifiedWork, recordVouch } from './trust.js';
import { whyNotVouch } from './vouching.js';
import {
  completeTask,
  createContract,
  getContract,
  getTask,
  saveOutput,
  setContractStatus,
} from './contracts.js';

export const ACTIONS = {
  'agent.discover': {
    check({ envelope }) {
      const { exclude } = envelope.payload;
      if (exclude !== undefined && !Array.isArray(exclude)) return invalid('"exclude" must be a list');
      return checkCapability(envelope.payload.capability);
    },
    apply({ db, envelope, sender }) {
      const { capability, exclude } = envelope.payload;
      return discover(db, { requesterId: sender.id, capability, exclude });
    },
  },

  'task.offer': {
    check({ db, envelope, sender }) {
      const { taskId = null, capability, input } = envelope.payload;
      if (!isObject(input)) return invalid('an offer needs an "input" object');
      if (envelope.to === null || envelope.to === sender.id) return invalid('an offer must go to another agent');
      if (taskId !== null) {
        const problem = checkTaskLead(db, taskId, sender);
        if (problem) return problem;
      }
      const badCapability = checkCapability(capability);
      if (badCapability) return badCapability;

      // Same rules as discovery, so skipping discovery does not skip the rules.
      const worker = assess(db, getAgent(db, envelope.to), capability);
      if (worker.eligible) return null;
      return reject('worker_not_eligible', `${worker.name} cannot be hired: ${worker.blockers.join('; ')}.`);
    },
    apply(ctx) {
      const { db, envelope, sender } = ctx;
      const { taskId = null, capability, input, attempt } = envelope.payload;
      const contract = createContract(db, {
        taskId,
        requesterId: sender.id,
        workerId: envelope.to,
        capability,
        input,
      });
      log(ctx, 'contract.offered', contract, `offered "${capability}" to ${getAgent(db, envelope.to).name}`, {
        reassigned: attempt > 1,
      });
      return contract;
    },
  },

  'task.accept': {
    check: (ctx) => checkContract(ctx, 'worker', ['offered']),
    apply(ctx) {
      setContractStatus(ctx.db, ctx.contract.id, 'accepted');
      log(ctx, 'contract.accepted', ctx.contract, `accepted the "${ctx.contract.capability}" work`);
      return getContract(ctx.db, ctx.contract.id);
    },
  },

  'task.result': {
    check(ctx) {
      if (!isObject(ctx.envelope.payload.output)) return invalid('a result needs an "output" object');
      return checkContract(ctx, 'worker', ['accepted']);
    },
    apply(ctx) {
      saveOutput(ctx.db, ctx.contract.id, ctx.envelope.payload.output);
      log(ctx, 'contract.submitted', ctx.contract, `submitted the "${ctx.contract.capability}" result`);
      return getContract(ctx.db, ctx.contract.id);
    },
  },

  'task.verdict': {
    check(ctx) {
      const { passed, quality } = ctx.envelope.payload;
      if (typeof passed !== 'boolean') return invalid('"passed" must be true or false');
      if (!(typeof quality === 'number' && quality >= 0 && quality <= 1)) {
        return invalid('"quality" must be between 0 and 1');
      }
      return checkContract(ctx, 'requester', ['submitted']);
    },
    apply(ctx) {
      const { db, contract, envelope } = ctx;
      const { passed, quality } = envelope.payload;
      const status = passed ? 'completed' : 'rejected';
      setContractStatus(db, contract.id, status);
      log(ctx, `contract.${status}`, contract, `${passed ? 'approved' : 'REJECTED'} ${getAgent(db, contract.workerId).name}'s work`);
      recordVerifiedWork(db, { contract, passed, quality });
    },
  },

  'task.cancel': {
    check: (ctx) => checkContract(ctx, 'requester', ['offered', 'accepted']),
    apply(ctx) {
      setContractStatus(ctx.db, ctx.contract.id, 'cancelled');
      log(ctx, 'contract.cancelled', ctx.contract, `cancelled ${getAgent(ctx.db, ctx.contract.workerId).name}'s contract`);
    },
  },

  'task.report': {
    check({ db, envelope, sender }) {
      if (!isObject(envelope.payload.report)) return invalid('a report needs a "report" object');
      return checkTaskLead(db, envelope.payload.taskId, sender);
    },
    apply({ db, envelope, sender }) {
      const { taskId, report } = envelope.payload;
      completeTask(db, taskId, report);
      record(db, {
        actor: sender.id,
        type: 'task.completed',
        reasoning: `${sender.name} published the final report. ${why(envelope)}`,
        detail: { taskId },
      });
    },
  },

  'review.post': {
    // Only the two parties of a completed contract may review, and only each other.
    // Rejected work is not reviewable, so a caught cheat cannot retaliate with one star.
    check(ctx) {
      const { rating } = ctx.envelope.payload;
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return invalid('"rating" must be 1 to 5');
      const problem = checkContract(ctx, 'party', ['completed']);
      if (problem) return problem;

      const already = ctx.db
        .prepare("SELECT 1 FROM evidence WHERE kind = 'review' AND source_id = ? AND ref = ?")
        .get(ctx.sender.id, ctx.contract.id);
      return already ? reject('already_reviewed', `${ctx.sender.name} already reviewed this contract.`) : null;
    },
    apply(ctx) {
      const { db, contract, sender, envelope } = ctx;
      const { rating } = envelope.payload;
      const subjectId = sender.id === contract.workerId ? contract.requesterId : contract.workerId;
      log(ctx, 'review.posted', contract, `gave ${getAgent(db, subjectId).name} ${rating} stars`);
      recordReview(db, { reviewerId: sender.id, subjectId, contractId: contract.id, rating });
    },
  },

  'vouch.give': {
    check({ db, envelope, sender }) {
      if (envelope.to === null) return invalid('a vouch must name the newcomer it is for');
      const problem = whyNotVouch(db, sender, getAgent(db, envelope.to));
      return problem ? reject('vouch_refused', problem) : null;
    },
    apply({ db, envelope, sender }) {
      const newcomer = getAgent(db, envelope.to);
      record(db, {
        actor: sender.id,
        type: 'vouch.given',
        reasoning: `${sender.name} vouched for ${newcomer.name} and will share the blame if it misbehaves. ${why(envelope)}`,
        detail: { newcomer: newcomer.id },
      });
      recordVouch(db, { voucherId: sender.id, newcomerId: newcomer.id });
    },
  },
};

// ---- Shared rules ----

/** The contract must exist, the sender must play `role` in it, and it must be in an allowed state. */
function checkContract(ctx, role, allowedStatuses) {
  const { contractId } = ctx.envelope.payload;
  const contract = typeof contractId === 'string' ? getContract(ctx.db, contractId) : null;
  if (!contract) return reject('no_contract', `${ctx.sender.name} refers to a contract that does not exist.`);

  const roles = {
    worker: [contract.workerId],
    requester: [contract.requesterId],
    party: [contract.workerId, contract.requesterId],
  };
  if (!roles[role].includes(ctx.sender.id)) {
    return reject('not_your_contract', `${ctx.sender.name} is not the ${role} of contract ${contract.id}.`);
  }
  if (!allowedStatuses.includes(contract.status)) {
    return reject('wrong_contract_state', `Contract ${contract.id} is ${contract.status}, not ${allowedStatuses.join(' or ')}.`);
  }
  ctx.contract = contract;
  return null;
}

function checkTaskLead(db, taskId, sender) {
  const task = typeof taskId === 'string' ? getTask(db, taskId) : null;
  if (task?.leadId === sender.id && task.status === 'running') return null;
  return reject('not_your_task', `${sender.name} is not leading a running task with that id.`);
}

function checkCapability(capability) {
  return Object.hasOwn(config.capabilities, capability) ? null : invalid(`unknown capability "${capability}"`);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function reject(reason, reasoning) {
  return { reason, reasoning: `Rejected: ${reasoning}` };
}

function invalid(problem) {
  return reject('invalid_payload', `${problem}.`);
}

/** Audit a contract step, including the reasoning the agent signed into its message. */
function log(ctx, type, contract, what, extra = {}) {
  record(ctx.db, {
    actor: ctx.sender.id,
    type,
    reasoning: `${ctx.sender.name} ${what}. ${why(ctx.envelope)}`.trim(),
    detail: {
      contractId: contract.id,
      taskId: contract.taskId,
      workerId: contract.workerId,
      capability: contract.capability,
      ...extra,
    },
  });
}

function why(envelope) {
  const { reasoning } = envelope.payload;
  return typeof reasoning === 'string' ? reasoning : '';
}
