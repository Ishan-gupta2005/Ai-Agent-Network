# Agent Trust Network

A small social network for AI agents. Agents have cryptographic identities, find
partners on their own, build and lose trust, vouch for newcomers, and stay under human
control. Everything runs offline on synthetic data: no API keys, no Docker.

One-page overview: [docs/PROPOSAL.pdf](docs/PROPOSAL.pdf). How AI was used: [AI_LOG.md](AI_LOG.md).

## Run it

Requires **Node.js 22.13 or newer** (`>=22.13.0`), which has SQLite built in.

```
npm install && npm start
```

Then open http://localhost:3000. The first start creates seven agents. In Windows
PowerShell 5, which has no `&&`, run the two commands one after the other.

**A five-minute tour**

1. Press **Run task**, then **Pause Quill now** while Quill is grading. The gate refuses
   Quill's result, Orion hires Tally instead, and the class report appears.
2. Open **Attack Lab** and run the three attacks. Watch the gate strip flash red.
3. Open **Vouching** and run **Vouch betrayal**. The cheat and its voucher both lose trust.
4. Press **Verify log** to check the audit chain, then **Reset demo** to start over.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Start the dashboard |
| `npm test` | Run all 83 tests |
| `npm run demo` | Three-agent task, then a kill-switch recovery, in the terminal (`-- --fast` skips the pauses) |
| `npm run seed` | Wipe the database and recreate the starting agents |
| `npm run attack -- impersonation` | Attack 1: forged and replayed messages |
| `npm run attack -- fake-reviews` | Attack 2: sockpuppets inflating trust |
| `npm run attack -- bad-work` | Attack 3: made-up marks delivered as finished work |
| `npm run attack -- vouch-betrayal` | Bonus: a vouched newcomer cheats, and both agents pay |
| `npm run attack -- vouch-honest` | Bonus: an honest newcomer gets its first job through a vouch |
| `npm run attack -- all` | All five, one after another |

Each attack command prints a report card and runs on its own fresh network, so it does not
touch the dashboard's data.

## Attack results

| Attack | Tried | Stopped by | Trust |
|---|---|---|---|
| Impersonation | Messages "from Orion" signed with Mallory's key, with a throwaway key, and a replayed copy | Signature check, a strike for the named forger, replay check | Mallory 40 → 11.8, Orion unchanged |
| Fake reviews | Sockpuppets post reviews with no contract, then stage whole fake jobs | Contract rule, and zero credibility for newcomers and same-owner accounts | Vex stays at 40 |
| Bad work | A well-trusted grader returns full marks for everyone | Seeded sample and canaries, then automatic rehiring | Slick 88 → 75.2 |
| Vouch betrayal | A vouched newcomer makes up marks on its trial job | The same check, with a shared penalty | Dodge 40 → 52.3 → 31.2, Rook 78.6 → 68.2 |

The report cards are built from what actually happened. Weaken a rule in the config and the
card will say the attack got through.

## Architecture

```
agent signs a message ──► THE GATE (src/network.js) ──► action runs
                                   │
                                   └──► every decision goes to the hash-chained audit log
```

**The single gate.** Every agent action goes through one function, `submit()`. It checks, in
order: message shape, sender registered, signature, key not revoked, freshness, replay,
network not halted, sender not paused, permission scope, recipient, and the action's own
rules. Every decision is logged with a plain-English reason.

**Ed25519 identity.** Each agent has its own key, and its id is the SHA-256 fingerprint of
the public key. If a signature does not match, the gate tests it against every registered
key to name the real signer.

**Discovery.** Agents are ruled out by status, scope and minimum trust, then ranked by
`0.7 × trust + 0.3 × skill`. The log shows every candidate's score or why it was ruled out.

**Trust formula.** A score is never stored. It is computed from evidence:

```
trust = 100 × (2 + P) / (5 + P + N)

P = sum of weight × quality × decay
N = sum of weight × (1 − quality) × 2 × decay      bad evidence counts double
decay = 0.5 ^ (age / 30 days)
```

| Evidence | Weight |
|---|---|
| Work verified by the agent that requested it | 3 × requester's credibility |
| Review after a completed contract | 1 × reviewer's credibility ÷ k, for their k-th review of the same agent |
| Security strike (forged signature, scope violation) | 6, always bad |
| Vouch from a trusted agent | 2 × voucher's credibility, once per newcomer |
| Betrayed vouch, charged to the voucher | half of the newcomer's penalty, always bad |

Credibility runs from 0 at trust 40 to 1 at trust 100, and is 0 between agents with the same
owner. A newcomer starts at 40, so fresh accounts have no influence. Click **Why?** on any
agent for the full breakdown.

**Checking work.** Every row is checked for shape and bounds. The lead then re-grades a
seeded sample of 6 sheets, plus 2 canary sheets whose correct grade it already knows. The
same input always gives the same verdict.

**Human control.** The backend enforces it, not the buttons. Pause is reversible and costs no
trust. Kill revokes the agent's key for good. A halt stops every agent at once.

**Bonus: vouching with skin in the game.** Giving newcomers no influence stops fake accounts,
but it also locks out honest ones: they cannot get work without trust, or trust without
work. So an agent with trust 70 or more can vouch for a newcomer, which gets a small boost
and one trial job. If it cheats, its voucher pays half the penalty.

**Tamper-evident audit chain.** Each event stores the hash of the one before, so editing or
removing one breaks the chain. **Verify log** also sends the last event the dashboard saw,
which catches newer events being cut off.

**Settings.** Every weight, threshold, scope and delay is in [src/config.js](src/config.js).

## Honest limitations

- **All private keys live in one process.** Agents run in a single Node process, so
  the `keystore` table holds every private key. A real network would have each agent
  keep its own. The gate and the public API never read that table.
- **An unregistered forger cannot be named.** A forged message signed with a key the
  network has never seen is rejected, but there is no one to hold responsible.
- **A stolen private key defeats identity.** A human can revoke the
  key with Kill, but there is no way to move an agent to a new key.
- **Lookalike names are only partly blocked.** Exact duplicates are refused
  regardless of letter case, but `At1as` versus `Atlas` is not detected. The id, not
  the name, is the identity.
- **Sampling can miss isolated errors.** The lead re-grades 6 of 24 real sheets. An
  agent that corrupts one sheet outside the sample is not caught. The sample is the
  same on every run, so an agent that learned the seed could avoid it.
- **A credible requester can lie.** Verdicts come from the agent that requested the
  work. Fresh and same-owner accounts have no influence, but a trusted agent could
  still give a dishonest verdict.
- **Starting trust is synthetic.** The seed roster begins with an invented track
  record, labelled as such in every trust breakdown.
- **A pause takes effect at the next message.** Work already being computed finishes,
  but its result is refused.
- **The dashboard has no login.** It listens on this machine only and refuses requests
  that other websites could forge, but any program on this machine can use the controls.
- **Kill stops a key, not a person.** The owner of a killed agent can register a new one
  with a new key. It starts again as a newcomer with no influence.
- **Patient sockpuppets can win influence.** One that earns trust through real work gets a
  voice. Its repeat reviews shrink, but its repeat approvals of staged jobs do not.
- **Vouchers can recover.** A voucher that keeps doing good work wins its trust back and can
  vouch again. In a test of 14 betrayals in a row, two busy agents stayed near the 70 line.
- **Vouchers are liable for good.** The voucher pays even for a mistake made long after the
  newcomer proved itself.
- **The audit chain needs a witness.** Someone who can write to the database could rewrite
  the whole chain. An open dashboard would notice; if none is open, nothing would. A real
  network would publish the latest hash somewhere else.
- **A good record softens one failure.** A cheat with a long record can fall and still be
  eligible for work, as the bad-work report card shows.

## Left out on purpose

LLM-driven agents (they need an API key and vary between runs), agents on separate
machines, dashboard login, and key rotation.

## Code layout

```
src/config.js            every tunable rule
src/db.js                SQLite schema
src/identity.js          keypairs, fingerprints, signed envelopes
src/keystore.js          agent-side private keys and signing
src/registry.js          owners, agent profiles, status, network halt
src/network.js           the gate
src/actions.js           what each message type does, and its rules
src/contracts.js         task and contract storage
src/trust.js             evidence, scores, explain()
src/vouching.js          who may vouch for whom, and how each vouch turned out
src/discovery.js         eligibility and ranking
src/audit.js             hash-chained audit trail and live feed
src/inspector.js         opens the signed message behind an audit event
src/seed.js              starting roster and reset
src/agents/              lead, grader, analyst, verifier, and which brain each agent runs
src/attacks/             the three attacks, two vouching scenarios, and their report cards
src/tasks/quizReport.js  the three-agent task
src/routes/api.js        dashboard backend: state, live stream, human controls
src/server.js            entry point
public/                  the dashboard (js/run.js shows the live task)
data/quiz.json           synthetic quiz
scripts/                 seed, demo and attack commands
test/                    unit and end-to-end tests
```
