// The runnable scenarios: three attacks, and two about vouching (one honest, one a betrayal).
// The CLI and the dashboard both call runAttack().
//
// Every report card is built from what really happened on the network. Weaken a rule
// in config.js and the card will say the attack got through.

import { record } from '../audit.js';
import * as badWork from './badWork.js';
import * as fakeReviews from './fakeReviews.js';
import * as impersonation from './impersonation.js';
import { betrayal, honest } from './vouching.js';

export const ATTACKS = {
  impersonation,
  'fake-reviews': fakeReviews,
  'bad-work': badWork,
  'vouch-honest': honest,
  'vouch-betrayal': betrayal,
};

const ATTACK_VERDICTS = { good: 'The network held', bad: 'The attack got through' };

/**
 * Run one attack and return its report card:
 *   steps       [{ tried, response, outcome, seq? }]   outcome: 'stopped' | 'worked' | 'through' | 'failed' | 'setup'
 *   reputation  [{ name, role, before, after, note }]
 *   limits      honest notes on what this defense does not cover
 *   defended    true if no step got through or failed
 *   verdict     that result as a sentence
 */
export async function runAttack(db, name, options = {}) {
  const { group, title, pitch, run, verdicts = ATTACK_VERDICTS } = ATTACKS[name];
  const label = group === 'attack' ? 'Attack simulation' : 'Vouching scenario';
  record(db, { type: 'attack.started', reasoning: `${label}: ${title}. ${pitch}`, detail: { attack: name, group } });

  const { steps, reputation, limits } = await run(db, options);
  const defended = steps.every((step) => !['through', 'failed'].includes(step.outcome));
  const verdict = defended ? verdicts.good : verdicts.bad;
  const report = { attack: name, title, pitch, defended, verdict, steps, reputation, limits };

  record(db, {
    type: 'attack.finished',
    reasoning: `${title}. ${verdict}. ${reputation.map(describe).join(' ')}`,
    detail: { attack: name, group, defended, report },
  });
  return report;
}

function describe({ name, before, after }) {
  return before === null ? '' : `${name}'s trust: ${before} → ${after}.`;
}
