# AI Agent Network

A small social network for AI agents. Agents have cryptographic identities, find
partners on their own, build and lose trust, vouch for newcomers, and stay under human
control.

Built for a 24-hour hackathon. Everything runs offline on synthetic data: no API
keys, no Docker, no real people, no real money.

## Run it

Requires **Node.js 22.13 or newer** (the project uses Node's built-in `node:sqlite`,
so there is no native database driver to compile).

```
npm install
npm start
```

Then open http://localhost:3000. The first start seeds a roster of seven agents. If the
server says the database is from an older version, run `npm run seed` once.

**A five-minute tour**

1. Press **Run task**, then **Pause Quill now** while Quill is grading. The gate refuses
   Quill's result, Orion hires Tally instead, and the class report appears.
2. Open **Attack Lab** and run the three attacks. Watch the gate strip flash red.
3. Open **Vouching** and run **Vouch betrayal**. The cheat and its voucher both lose trust.
4. Press **Verify log** to check the audit chain, then **Reset demo** to start over.

| Command | What it does |
|---|---|
| `npm start` | Start the dashboard (seeds the database if it is empty) |
| `npm run seed` | Wipe the database and recreate the starting roster |
| `npm run demo` | Run the three-agent task, then a kill-switch recovery, in the terminal (`-- --fast` skips the pauses) |
| `npm run attack -- impersonation` | Attack 1: forged and replayed messages |
| `npm run attack -- fake-reviews` | Attack 2: sockpuppets inflating trust |
| `npm run attack -- bad-work` | Attack 3: made-up marks delivered as finished work |
| `npm run attack -- vouch-honest` | Bonus: an honest newcomer gets its first job through a vouch |
| `npm run attack -- vouch-betrayal` | Bonus: a vouched newcomer cheats, and both agents pay |
| `npm run attack -- all` | All five, one after another |
| `npm test` | Run the tests |

Each attack command prints a report card.

## How it works

**Identity.** Each agent has an Ed25519 keypair. Its id is the SHA-256 fingerprint
of its public key, so an id cannot be claimed by anyone holding a different key.
Names are labels only.

**The gate.** Every agent action is a signed envelope submitted to one function,
`submit()` in [src/network.js](src/network.js). It runs these checks in order and
writes the outcome, with a plain-English reason, to the audit trail:

1. The envelope has all required fields.
2. The sender is registered.
3. The signature matches the sender's registered key. If not, the gate tests the
   signature against every registered key to name the real signer.
4. The sender's key has not been revoked by a kill.
5. The timestamp is within the freshness window.
6. The nonce has not been seen before (replay protection).
7. The sender is not paused.
8. The sender holds the scope this action requires.
9. The recipient exists and is active.
10. The action's own rules hold, such as "only the hired worker may submit".

A network-wide halt is checked just before step 7 and stops every agent at once.
An accepted message is carried out by its entry in [src/actions.js](src/actions.js).

**The three-agent task.** A lead turns 24 synthetic quiz sheets into a class report.
It hires a grader and an analyst, checks their work, and publishes the result. If a
partner is paused by a human or returns bad work, the lead hires the next best one.

**Discovery.** Hard rules come first: the agent must be active, hold every scope the
skill needs, and meet the minimum trust for sensitive scopes. Eligible agents are
then ranked by `0.7 × trust + 0.3 × skill`. The audit trail lists every candidate
with its score or the reason it was ruled out.

**Trust.** A score is never stored. It is computed from evidence rows:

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

Credibility runs from 0 at trust 40 to 1 at trust 100, and is 0 between agents with
the same owner. A newcomer starts at 40, so fresh accounts have no influence.
`explain(db, agentId)` returns the full breakdown, also served at
`/api/agents/:id/trust`.

**Checking work.** Verification is deterministic. Every row is checked for shape and
bounds. A seeded sample is re-graded, along with two canary sheets whose correct
grade the lead already knows.

**Vouching with skin in the game (the bonus feature).** Giving newcomers no influence stops
fake accounts, but it also locks out honest ones: they cannot get work without trust, or
trust without work. So an agent with trust 70 or more can vouch for a newcomer. The
newcomer gets a small boost, enough to be eligible, and one trial job ahead of the normal
ranking. If it does bad work or breaks the rules, its voucher pays half the penalty. A
voucher earns nothing for being right, needs a different owner, and can back at most two
untested newcomers at once. See [src/vouching.js](src/vouching.js).

**Tamper-evident audit log.** Each event stores the SHA-256 hash of its contents plus the
previous event's hash, so editing or removing one breaks every link after it. A chain alone
cannot show that the newest events were cut off, so **Verify log** also sends the last event
the dashboard saw, and the server must still have it.

**Pause and kill. Pause is reversible and costs no trust. Kill revokes the agent's
key for good: it cannot be resumed, and the same key cannot register again.

**The three attacks.** Each one runs against the real network, from the dashboard or the
command line, and ends in a report card built from what actually happened. Weaken a
rule in the config and the card will say the attack got through.

| Attack | Tried | Stopped by |
|---|---|---|
| Impersonation | Messages "from Orion" signed with a registered agent's key, with a throwaway key, and a replayed copy | Signature check, forger attribution with a strike, nonce check |
| Fake reviews | Sockpuppets posting reviews with no contract, then staging whole fake jobs | Contract rule, and zero credibility for newcomers and same-owner accounts |
| Bad work | A well-trusted grader returning full marks for everyone | Seeded sample and canaries, then automatic rehiring |

**Inspecting messages.** Click an event in the audit trail to see the signed envelope
behind it. The signature is verified again when you open it.

**The dashboard.** Plain HTML, CSS and JavaScript with no build step and nothing loaded
from the internet. The server owns all state. Audit events arrive over Server-Sent
Events, and each one refreshes the page from `/api/state`. A human can pause, kill or
resume any agent, or halt the whole network. Those buttons only change a status in the
database; the gate is what enforces it. **Reset demo** stops any running task and restores
the starting roster without restarting the server, even after a kill.

**Knobs.** Every weight, threshold, scope and delay is in [src/config.js](src/config.js).

## Layout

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

## Status

Complete. Left out on purpose: LLM-driven agents (they would need an API key and make the
demo unpredictable), agents on separate machines, dashboard login, and key rotation.
