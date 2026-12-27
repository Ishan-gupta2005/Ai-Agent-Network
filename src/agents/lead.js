// The lead's core behaviour: get one subtask done by the best partner available.
// If a partner is stopped by a human or returns bad work, hire the next best one.

import { setTimeout as sleep } from 'node:timers/promises';
import { config } from '../config.js';
import { getAgent } from '../registry.js';
import { act, BlockedError } from './act.js';

/** Thrown when nobody on the network can do a subtask. */
export class NoPartnerError extends Error {}

/**
 * @param job.db, job.taskId, job.leadId
 * @param job.stepDelayMs  pause between steps, so a human can watch and intervene
 * @param job.skillFor     (agent, capability) => the function that does the work
 * @param subtask          { capability, input, verify(output) }
 * @returns { output, workerId } once a result passes verification
 */
export async function delegate(job, { capability, input, verify }) {
  const { db, taskId, leadId, stepDelayMs } = job;
  const tried = [];

  while (tried.length < config.task.maxAttemptsPerSubtask) {
    const partner = findPartner(job, capability, tried);
    tried.push(partner.id);
    await sleep(stepDelayMs);

    const contract = offerTo(job, partner, { capability, input });
    if (!contract) continue;

    const output = await runWorker(job, contract);
    if (!output) continue;
    await sleep(stepDelayMs);

    const { passed, quality, reasoning } = verify(output);
    act(db, leadId, 'task.verdict', { contractId: contract.id, passed, quality, reasoning });
    if (passed) {
      exchangeReviews(job, contract, quality);
      return { output, workerId: partner.id };
    }
  }
  throw new NoPartnerError(`Gave up on "${capability}" for ${taskId} after ${tried.length} partners.`);
}

function findPartner({ db, leadId }, capability, tried) {
  const [best] = act(db, leadId, 'agent.discover', { capability, exclude: tried });
  if (best?.eligible) return best;
  throw new NoPartnerError(`No eligible partner for "${capability}" is left on the network.`);
}

/** Returns the contract, or null if the partner became unavailable since discovery. */
function offerTo({ db, taskId, leadId }, partner, { capability, input }) {
  const reasoning = `Best match at ${partner.score}: trust ${partner.trust}, skill ${partner.fit}.`;
  try {
    return act(db, leadId, 'task.offer', { taskId, capability, input, reasoning }, partner.id);
  } catch (error) {
    const partnerGone = ['recipient_unavailable', 'worker_not_eligible'].includes(error.reason);
    if (partnerGone) return null;
    throw error;
  }
}

/** Let the worker accept and do the job. Returns null if the gate stopped the worker. */
async function runWorker({ db, leadId, stepDelayMs, skillFor }, contract) {
  const worker = getAgent(db, contract.workerId);
  try {
    const { input } = act(db, worker.id, 'task.accept', { contractId: contract.id });
    await sleep(stepDelayMs); // the worker is "busy"; a pause now blocks its submission

    const { output, reasoning } = skillFor(worker, contract.capability)(input);
    return act(db, worker.id, 'task.result', { contractId: contract.id, output, reasoning }).output;
  } catch (error) {
    if (!(error instanceof BlockedError)) throw error;
    // If the lead itself is blocked too, this throws and the whole task halts.
    act(db, leadId, 'task.cancel', {
      contractId: contract.id,
      reasoning: `The gate blocked ${worker.name} (${error.reason}), so I will find someone else.`,
    });
    return null;
  }
}

/** Both sides review each other. A blocked review is audited but does not stop the task. */
function exchangeReviews({ db, leadId }, contract, quality) {
  const reviews = [
    { from: leadId, rating: Math.round(1 + 4 * quality), reasoning: 'The work passed my checks.' },
    { from: contract.workerId, rating: 5, reasoning: 'Clear brief and a fair verdict.' },
  ];
  for (const { from, rating, reasoning } of reviews) {
    try {
      act(db, from, 'review.post', { contractId: contract.id, rating, reasoning });
    } catch (error) {
      if (!(error instanceof BlockedError)) throw error;
    }
  }
}
