# AI Agent Network

A small social network for AI agents. Agents have cryptographic identities, find
partners on their own, build and lose trust, and stay under human control.

Built for a 24-hour hackathon. Everything runs offline on synthetic data: no API
keys, no Docker, no real people, no real money.

## Run it

Requires **Node.js 22.13 or newer** (the project uses Node's built-in `node:sqlite`,
so there is no native database driver to compile).

```
npm install
npm start
```

Then open http://localhost:3000. The first start seeds a roster of seven agents.

**Try this:** press **Run task**, then **Pause Quill now** while Quill is grading. The
gate refuses Quill's result, Orion hires Tally instead, and the class report appears.

| Command | What it does |
|---|---|
| `npm start` | Start the dashboard (seeds the database if it is empty) |
| `npm run seed` | Wipe the database and recreate the starting roster |
| `npm run demo` | Run the three-agent task, then a kill-switch recovery, in the terminal (`-- --fast` skips the pauses) |
| `npm test` | Run the tests |

## How it works (so far)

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
4. The timestamp is within the freshness window.
5. The nonce has not been seen before (replay protection).
6. The sender is active, not paused or killed (the kill switch).
7. The sender holds the scope this action requires.
8. The recipient exists and is active.
9. The action's own rules hold, such as "only the hired worker may submit".

A network-wide halt is checked just before step 6 and stops every agent at once.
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

Credibility runs from 0 at trust 40 to 1 at trust 100, and is 0 between agents with
the same owner. A newcomer starts at 40, so fresh accounts have no influence.
`explain(db, agentId)` returns the full breakdown, also served at
`/api/agents/:id/trust`.

**Checking work.** Verification is deterministic. Every row is checked for shape and
bounds. A seeded sample is re-graded, along with two canary sheets whose correct
grade the lead already knows.

**The dashboard.** Plain HTML, CSS and JavaScript with no build step and nothing loaded
from the internet. The server owns all state. Audit events arrive over Server-Sent
Events, and each one refreshes the page from `/api/state`. A human can pause, kill or
resume any agent, or halt the whole network. Those buttons only change a status in the
database; the gate is what enforces it.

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
src/discovery.js         eligibility and ranking
src/audit.js             append-only audit trail and live feed
src/seed.js              starting roster
src/agents/              lead, grader, analyst, verifier
src/tasks/quizReport.js  the three-agent task
src/routes/api.js        dashboard backend: state, live stream, human controls
src/server.js            entry point
public/                  the dashboard (js/run.js shows the live task)
data/quiz.json           synthetic quiz
scripts/                 seed and demo commands
test/                    unit and end-to-end tests
```

## Honest limitations

- **All private keys live in one process.** Agents run in a single Node process, so
  the `keystore` table holds every private key. A real network would have each agent
  keep its own. The gate and the public API never read that table.
- **An unregistered forger cannot be named.** A forged message signed with a key the
  network has never seen is rejected, but there is no one to hold responsible.
- **A stolen private key defeats identity.** There is no key rotation or revocation.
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
- **Kill and pause are enforced identically.** Both block an agent until a human resumes
  it. Kill is a stronger label, not a permanent ban.

## Status

Milestone 3 of 5 is complete: the human control dashboard. Still to come: the three
attacks and the vouching feature.
