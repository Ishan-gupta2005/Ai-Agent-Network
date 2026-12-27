// Discovery: given a skill, rank every agent that offers it and say why.
// Hard rules decide who is eligible; trust and skill level decide the order.
// One exception to the order: a newcomer someone vouched for gets one trial job first.
// Without it, a newcomer would always rank last and never get the chance to prove itself.

import { config } from './config.js';
import { getAgent, listAgents } from './registry.js';
import { getTrust } from './trust.js';
import { record } from './audit.js';
import { trialVoucher } from './vouching.js';

/** Rank candidates for `capability`, best first. Ineligible agents are listed with the reason. */
export function discover(db, { requesterId, capability, exclude = [] }) {
  const candidates = listAgents(db)
    .filter((agent) => agent.id !== requesterId && capability in agent.capabilities)
    .map((agent) => assess(db, agent, capability, exclude))
    .sort(byRank);

  record(db, {
    actor: requesterId,
    type: 'discovery.ranked',
    reasoning: `${getAgent(db, requesterId).name} searched for "${capability}". ${candidates.map(describe).join(' ')}`,
    detail: { capability, candidates },
  });
  return candidates;
}

/** Can this agent be hired for this skill, and how good a match is it? */
export function assess(db, agent, capability, exclude = []) {
  const trust = getTrust(db, agent.id);
  const fit = agent.capabilities[capability] ?? 0;
  const { needs } = config.capabilities[capability];
  const { trustWeight, fitWeight, minTrustForScope, defaultMinTrust } = config.discovery;
  const minTrust = Math.max(defaultMinTrust, ...needs.map((scope) => minTrustForScope[scope] ?? 0));
  const missing = needs.filter((scope) => !agent.scopes.includes(scope));

  const blockers = [];
  if (!(capability in agent.capabilities)) blockers.push(`does not offer "${capability}"`);
  if (exclude.includes(agent.id)) blockers.push('already tried for this subtask');
  if (agent.status !== 'active') blockers.push(`is ${agent.status}`);
  if (missing.length > 0) blockers.push(`lacks scope ${missing.join(', ')}`);
  if (trust < minTrust) blockers.push(`trust ${trust} is below the required ${minTrust}`);

  return {
    id: agent.id,
    name: agent.name,
    trust,
    fit,
    trialVoucher: trialVoucher(db, agent.id)?.name ?? null,
    score: Number((trustWeight * trust + fitWeight * fit * 100).toFixed(1)),
    eligible: blockers.length === 0,
    blockers,
  };
}

// Names break exact ties, so the same network state always gives the same choice.
function byRank(a, b) {
  const onTrial = (candidate) => candidate.trialVoucher !== null;
  return b.eligible - a.eligible || onTrial(b) - onTrial(a) || b.score - a.score || a.name.localeCompare(b.name);
}

function describe({ name, eligible, score, trust, fit, blockers, trialVoucher: voucher }) {
  if (!eligible) return `${name}: ruled out, ${blockers.join('; ')}.`;
  const trial = voucher ? `trial job, vouched for by ${voucher}, ` : '';
  return `${name}: ${trial}match ${score} (trust ${trust}, skill ${fit}).`;
}
