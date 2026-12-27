// The three runnable attacks. The CLI and the dashboard both call runAttack().
//
// Every report card is built from what really happened on the network. Weaken a rule
// in config.js and the card will say the attack got through.

import { record } from '../audit.js';
import * as badWork from './badWork.js';
import * as fakeReviews from './fakeReviews.js';
import * as impersonation from './impersonation.js';

export const ATTACKS = {
  impersonation,
  'fake-reviews': fakeReviews,
  'bad-work': badWork,
};

/**
 * Run one attack and return its report card:
 *   steps       [{ tried, response, outcome, seq? }]  outcome: 'stopped' | 'through' | 'setup'
 *   reputation  [{ name, role, before, after, note }]
 *   limits      honest notes on what this defense does not cover
 *   defended    true if no step got through
 */
export async function runAttack(db, name, options = {}) {
  const { title, pitch, run } = ATTACKS[name];
  record(db, { type: 'attack.started', reasoning: `Attack simulation: ${title}. ${pitch}`, detail: { attack: name } });

  const { steps, reputation, limits } = await run(db, options);
  const defended = steps.every((step) => step.outcome !== 'through');
  const report = { attack: name, title, pitch, defended, steps, reputation, limits };

  record(db, {
    type: 'attack.finished',
    reasoning: `${title}: ${defended ? 'the network held' : 'THE ATTACK GOT THROUGH'}. ${reputation.map(describe).join(' ')}`,
    detail: { attack: name, defended, report },
  });
  return report;
}

function describe({ name, before, after }) {
  return before === null ? '' : `${name}'s trust: ${before} → ${after}.`;
}
