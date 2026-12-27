// How an agent does anything: sign a message and put it through the gate.

import { signAs } from '../keystore.js';
import { submit } from '../network.js';

/** Thrown when the gate refuses an agent, for example because a human paused it. */
export class BlockedError extends Error {
  constructor(agentId, rejection) {
    super(rejection.reasoning);
    this.agentId = agentId;
    this.reason = rejection.reason;
  }
}

/** Send one signed message as `agentId`. Returns the action's result or throws BlockedError. */
export function act(db, agentId, type, payload, to = null) {
  const outcome = submit(db, signAs(db, agentId, { type, payload, to }));
  if (!outcome.ok) throw new BlockedError(agentId, outcome);
  return outcome.result;
}
