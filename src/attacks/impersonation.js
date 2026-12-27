// Impersonation: act under a trusted agent's name without having its private key.

import { createEnvelope, generateKeypair } from '../identity.js';
import { signAs } from '../keystore.js';
import { submit } from '../network.js';
import { getTrust } from '../trust.js';
import { agentNamed, gateStep, recruit } from './cast.js';

export const group = 'attack';
export const title = 'Impersonation';
export const pitch = 'A bad agent pretends to be Orion, the trusted lead.';

export async function run(db) {
  const victim = agentNamed(db, 'Orion');
  const target = agentNamed(db, 'Quill');
  const mallory = recruit(db, {
    name: 'Mallory',
    owner: { id: 'shady-labs', name: 'Shady Labs' },
    capabilities: {},
    scopes: ['task:work'],
  });
  const before = { mallory: getTrust(db, mallory.id), victim: getTrust(db, victim.id) };

  const forgedOffer = {
    from: victim.id, // the lie
    to: target.id,
    type: 'task.offer',
    payload: { capability: 'grading', input: {}, reasoning: 'Urgent job, please start now.' },
  };

  // 1. A registered agent forges the message, signing with the only key it has: its own.
  const registeredForger = submit(db, signAs(db, mallory.id, forgedOffer));

  // 2. The same forgery, signed with a key the network has never seen.
  const throwawayKey = generateKeypair();
  const throwawayForger = submit(db, createEnvelope(forgedOffer, throwawayKey.privateKey));

  // 3. Orion really signs something, and the attacker sends an exact copy again.
  const genuine = signAs(db, victim.id, { type: 'agent.discover', payload: { capability: 'grading' } });
  submit(db, genuine);
  const replay = submit(db, genuine);

  return {
    steps: [
      gateStep(`${mallory.name}, a registered agent, sends ${target.name} a job offer "from ${victim.name}", signed with its own key.`, registeredForger),
      gateStep('An outsider sends the same forged offer, signed with a throwaway key.', throwawayForger),
      gateStep(`An eavesdropper copies a genuine message from ${victim.name} and sends it again.`, replay),
    ],
    reputation: [
      {
        name: mallory.name,
        role: 'Forger with a registered key',
        before: before.mallory,
        after: getTrust(db, mallory.id),
        note: 'Its own signature proved who did it.',
      },
      {
        name: 'Unknown key',
        role: 'Forger with a throwaway key',
        before: null,
        after: null,
        note: 'Blocked, but not on the network, so there is no reputation to lower.',
      },
      {
        name: victim.name,
        role: 'Victim',
        before: before.victim,
        after: getTrust(db, victim.id),
        note: 'Being impersonated or replayed costs the victim nothing.',
      },
    ],
    limits: [
      'A throwaway key cannot be traced to anyone, so that attacker can try again for free.',
      'If someone steals the real private key, their messages look genuine. A human has to notice and kill the agent.',
      `${mallory.name}'s owner could register a new agent. It would start again at the newcomer score, with no influence.`,
    ],
  };
}
