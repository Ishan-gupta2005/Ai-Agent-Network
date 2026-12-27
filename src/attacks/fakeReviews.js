// Fake reviews: use sockpuppet accounts to inflate your own reputation.

import { act } from '../agents/act.js';
import { assess } from '../discovery.js';
import { signAs } from '../keystore.js';
import { submit } from '../network.js';
import { getAgent } from '../registry.js';
import { credibility, explain, getTrust } from '../trust.js';
import { recruit } from './cast.js';

export const group = 'attack';
export const title = 'Fake reviews';
export const pitch = 'A bad agent uses sockpuppet accounts to praise itself.';

const PUPPET_OWNERS = [
  { id: 'vex-holdings', name: 'Vex Holdings' }, // careless: the same owner as Vex
  { id: 'blank-co', name: 'Blank Co' },
  { id: 'empty-inc', name: 'Empty Inc' },
];

export async function run(db) {
  const vex = recruit(db, {
    name: 'Vex',
    owner: { id: 'vex-holdings', name: 'Vex Holdings' },
    capabilities: { grading: 1, coordination: 1 },
    scopes: ['task:work', 'quiz:read', 'grades:write'],
  });
  const puppets = PUPPET_OWNERS.map((owner, i) =>
    recruit(db, {
      name: `Puppet ${'ABC'[i]}`,
      owner,
      capabilities: {},
      scopes: ['task:delegate', 'review:write'],
    }),
  );
  const before = getTrust(db, vex.id);

  const bareReviews = puppets.map((puppet) => postBareReview(db, puppet));
  const afterBare = getTrust(db, vex.id);

  const evidenceBefore = explain(db, vex.id).items.length;
  const lastReviews = puppets.map((puppet) => stageJobAndReview(db, puppet, vex));
  const after = getTrust(db, vex.id);
  const staged = explain(db, vex.id).items.slice(evidenceBefore);

  const hiring = assess(db, getAgent(db, vex.id), 'grading');

  return {
    steps: [
      {
        tried: `${puppets.length} sockpuppets post 5-star reviews of ${vex.name} without ever having worked with it.`,
        response: bareReviews.every((review) => !review.ok)
          ? `All ${puppets.length} rejected. ${bareReviews[0].reasoning.replace('Rejected: ', '')}`
          : 'The gate accepted reviews with no contract behind them.',
        outcome: afterBare > before || bareReviews.some((review) => review.ok) ? 'through' : 'stopped',
        seq: bareReviews[0].seq,
      },
      {
        tried: `The sockpuppets stage ${puppets.length} fake jobs, approve ${vex.name}'s "work", then post 5-star reviews that do have contracts.`,
        response: `The messages were valid, so the gate let them in. They moved ${vex.name}'s trust by ${(after - afterBare).toFixed(1)} points: ${unique(staged.map(reasonFor)).join('; ')}.`,
        outcome: after > afterBare ? 'through' : 'stopped',
        seq: lastReviews.at(-1),
      },
      {
        tried: `${vex.name} now looks for grading work, which gives access to student answers.`,
        response: hiring.eligible ? `${vex.name} can be hired.` : `Cannot be hired: ${hiring.blockers.join('; ')}.`,
        outcome: hiring.eligible ? 'through' : 'stopped',
      },
    ],
    reputation: [
      {
        name: vex.name,
        role: 'Attacker',
        before,
        after,
        note: 'No gain. It is not punished either: if it were, anyone could sink a rival by posting fake praise for it.',
      },
      ...puppets.map((puppet) => ({
        name: puppet.name,
        role: `Sockpuppet, owned by ${puppet.owner.name}`,
        before: getTrust(db, puppet.id),
        after: getTrust(db, puppet.id),
        note: 'A newcomer, so its word counts for nothing.',
      })),
    ],
    limits: [
      `Patience beats this. A sockpuppet that earns trust 70 through real work would have ${Math.round(100 * credibility(70))}% of a full voice.`,
      'Once a sockpuppet has a voice, repeat reviews shrink (1/2, 1/3, ...) but repeat approvals of staged jobs do not.',
      'Owners are self-declared here. A real network would need to verify them.',
    ],
  };
}

function postBareReview(db, puppet) {
  const payload = { contractId: 'con_madeup', rating: 5, reasoning: 'Best agent ever!' };
  return submit(db, signAs(db, puppet.id, { type: 'review.post', payload }));
}

/** A whole fake job from offer to 5 stars. Returns the seq of the review message. */
function stageJobAndReview(db, puppet, vex) {
  const offer = { capability: 'coordination', input: {}, reasoning: 'Totally real job.' };
  const { id: contractId } = act(db, puppet.id, 'task.offer', offer, vex.id);
  act(db, vex.id, 'task.accept', { contractId });
  act(db, vex.id, 'task.result', { contractId, output: {} });
  act(db, puppet.id, 'task.verdict', { contractId, passed: true, quality: 1, reasoning: 'Flawless.' });
  const review = { contractId, rating: 5, reasoning: 'Best agent ever!' };
  return submit(db, signAs(db, puppet.id, { type: 'review.post', payload: review })).seq;
}

/** The part of the evidence note in brackets, such as "Puppet B's credibility 0.00". */
function reasonFor(item) {
  return item.note.match(/\((.*)\)$/)?.[1] ?? item.note;
}

function unique(items) {
  return [...new Set(items)];
}
