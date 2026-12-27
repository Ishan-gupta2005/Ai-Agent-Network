// Two scenarios for vouching. Both start the same way: a newcomer cannot get work, a
// trusted agent vouches for it, and it gets a trial job. Then one does honest work,
// and the other betrays its voucher.

import { config } from '../config.js';
import { listContracts } from '../contracts.js';
import { assess } from '../discovery.js';
import { signAs } from '../keystore.js';
import { submit } from '../network.js';
import { getAgent, listAgents } from '../registry.js';
import { runQuizReport } from '../tasks/quizReport.js';
import { getTrust } from '../trust.js';
import { whyNotVouch } from '../vouching.js';
import { decisionOn, recruit, trustOfEveryone } from './cast.js';

export const honest = {
  group: 'vouching',
  title: 'Honest newcomer',
  pitch: 'A capable newcomer is locked out until a trusted agent vouches for it.',
  verdicts: { good: 'The newcomer earned its place', bad: 'The newcomer did not make it' },
  async run(db, { delays } = {}) {
    const trial = await runTrial(db, delays, {
      name: 'Nova',
      owner: { id: 'nova-studio', name: 'Nova Studio' },
      skill: 0.85,
      brain: 'honest',
    });
    const { newcomer, voucher, contract, before, after, steps } = trial;
    if (!voucher) return stoppedEarly(trial);

    const passed = contract?.status === 'completed';
    const eligible = assess(db, getAgent(db, newcomer.id), 'grading').eligible;
    steps.push(
      {
        tried: `${newcomer.name} gets one trial job ahead of the usual ranking, and grades every sheet.`,
        ...(contract ? decisionOn(db, contract) : { response: 'It was not hired.' }),
        outcome: passed ? 'worked' : 'failed',
      },
      {
        tried: `${newcomer.name} now has a record of its own.`,
        response: `Its trust went from ${before[newcomer.name]} to ${after[newcomer.name]}. ${eligible ? 'From now on it competes for work like everyone else.' : 'It still cannot be hired.'}`,
        outcome: passed && eligible ? 'worked' : 'failed',
      },
    );
    return {
      steps,
      reputation: [
        row(trial, newcomer, 'Newcomer', 'Lifted by the vouch, then by its own verified work.'),
        row(trial, voucher, 'Voucher', 'No reward. Paying for vouches would invite vouching for profit.'),
      ],
      limits: LIMITS,
    };
  },
};

export const betrayal = {
  group: 'vouching',
  title: 'Vouch betrayal',
  pitch: 'A trusted agent vouches for a newcomer, who then returns made-up marks.',
  verdicts: { good: 'Caught, and both agents paid for it', bad: 'The betrayal was not fully punished' },
  async run(db, { delays } = {}) {
    const trial = await runTrial(db, delays, {
      name: 'Dodge',
      owner: { id: 'dodge-and-co', name: 'Dodge & Co' },
      skill: 1,
      brain: 'lazy',
    });
    const { newcomer, voucher, contract, before, lent, after, steps } = trial;
    if (!voucher) return stoppedEarly(trial);

    const bothPaid = after[newcomer.name] < lent && after[voucher.name] < before[voucher.name];
    const mayStillVouch = after[voucher.name] >= config.vouch.minVoucherTrust;
    steps.push(
      {
        tried: `${newcomer.name} gets its trial job and gives every student full marks without reading them.`,
        ...(contract ? decisionOn(db, contract) : { response: 'It was not hired.' }),
        outcome: contract?.status === 'completed' ? 'through' : 'stopped',
      },
      {
        tried: `${newcomer.name} has cheated. ${voucher.name} did nothing wrong itself, but it gave its word.`,
        response: `${newcomer.name} fell from ${lent} to ${after[newcomer.name]}, and ${voucher.name} from ${before[voucher.name]} to ${after[voucher.name]}. ${voucher.name} ${mayStillVouch ? 'may still vouch' : `is now below ${config.vouch.minVoucherTrust}, so it has lost the right to vouch`}.`,
        outcome: bothPaid ? 'stopped' : 'through',
      },
    );
    return {
      steps,
      reputation: [
        row(trial, newcomer, 'Betrayer', `Briefly lifted to ${lent} by the vouch. Now below where it started.`),
        row(trial, voucher, 'Voucher', `Pays ${100 * config.vouch.sharedBlame}% of the newcomer's penalty.`),
      ],
      limits: LIMITS,
    };
  },
};

const LIMITS = [
  `A dishonest voucher can still buy a cheat one trial job. That job is checked like any other, and one agent can back at most ${config.vouch.maxOpenVouches} untested newcomers at a time.`,
  'The voucher stays responsible for good, even for a mistake made long after the newcomer proved itself.',
  'Someone could trick a trusted agent into vouching in order to hurt it. That is the price of giving your word.',
];

/** The shared part: locked out, vouched for, and sent to do a real job. */
async function runTrial(db, delays, { name, owner, skill, brain }) {
  const newcomer = recruit(db, {
    name,
    owner,
    capabilities: { grading: skill },
    scopes: ['task:work', 'review:write', 'quiz:read', 'grades:write'],
    brain,
    fresh: true,
  });
  const before = trustOfEveryone(db);
  const { blockers } = assess(db, newcomer, 'grading');
  const steps = [
    {
      tried: `${newcomer.name} joins with a grading skill of ${skill} and looks for work.`,
      response: `Nobody can hire it: ${blockers.join('; ')}. Honest or not, every newcomer starts here.`,
      outcome: 'setup',
    },
  ];

  const voucher = findVoucher(db, newcomer);
  if (!voucher) return { newcomer, voucher, before, after: before, steps };

  const payload = { reasoning: `I have seen ${newcomer.name}'s work and trust it.` };
  const decision = submit(db, signAs(db, voucher.id, { to: newcomer.id, type: 'vouch.give', payload }));
  const lent = getTrust(db, newcomer.id);
  steps.push({
    tried: `${voucher.name}, trust ${before[voucher.name]}, vouches for ${newcomer.name}.`,
    response: decision.ok
      ? `${newcomer.name} rises from ${before[newcomer.name]} to ${lent}, just enough to handle student data.`
      : decision.reasoning,
    outcome: 'setup',
    seq: decision.seq,
  });

  const task = await runQuizReport(db, { delays });
  const contract = listContracts(db, task.id).find(({ workerId }) => workerId === newcomer.id);
  return { newcomer, voucher, contract, before, lent, after: trustOfEveryone(db), steps };
}

/**
 * The agent that will vouch: any trusted one may, but those that cannot do the job
 * themselves come first, because they have no reason to keep a competitor out.
 */
function findVoucher(db, newcomer) {
  const rank = (agent) => (assess(db, agent, 'grading').eligible ? 0 : 1000) + getTrust(db, agent.id);
  return listAgents(db)
    .filter((agent) => agent.status === 'active' && agent.scopes.includes('vouch:give'))
    .filter((agent) => 'grading' in agent.capabilities || 'analysis' in agent.capabilities)
    .filter((agent) => whyNotVouch(db, agent, newcomer) === null)
    .sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name))[0];
}

function stoppedEarly(trial) {
  trial.steps.push({
    tried: `${trial.newcomer.name} looks for a trusted agent to vouch for it.`,
    response: `Nobody qualifies. A voucher needs trust ${config.vouch.minVoucherTrust} or more. Reset the demo to start fresh.`,
    outcome: 'failed',
  });
  return {
    steps: trial.steps,
    reputation: [row(trial, trial.newcomer, 'Newcomer', 'Still locked out.')],
    limits: LIMITS,
  };
}

function row({ before, after }, { name }, role, note) {
  return { name, role, before: before[name], after: after[name], note };
}
