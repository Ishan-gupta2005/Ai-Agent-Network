# AI Log

A record of how AI (Claude Code) was used on this project: what I asked for, what it
proposed, and where I changed its direction.

## 1. Architecture plan (2026-12-27)

**Asked for:** a design plan before any code, covering the task, architecture, trust
formula, attack defenses, bonus options, tradeoffs, and milestones.

**AI proposed:** one backend "gate" that every agent action passes through (signature,
kill switch, scope, audit), a Beta-style trust formula where bad evidence counts
double, and four tradeoffs with two options each.

**My decisions:**

| Choice | Picked | Why |
|---|---|---|
| Task | Class quiz report | Education fit, and every step has a checkable ground truth |
| Bonus | Vouching with skin in the game | Fixes the cold-start problem our own Sybil defense creates |
| Storage | Built-in `node:sqlite` | No native dependency to fail on install |
| Agent logic | Deterministic rules, no LLM | Offline, identical on every run |
| Runtime | One process, all traffic through the signed gate | Fewer things to break in a live demo |
| After bad work | Auto-reassign to the next-best partner | Shows the network healing itself |

## 2. Refinement: deterministic bad-work verification (2026-12-28)

**AI proposed:** the lead agent catches bad work by re-grading a *random* sample of
the worker's output.

**What I changed:** random sampling could miss the bad rows on an unlucky draw and
make the live demo flaky. Verification will instead be deterministic:

- shape and bounds checks on every row, and
- a seeded sample plus known canary items checked against the answer key.

**Result:** catching bad work is 100% reproducible. To be built in Milestone 2.

## 3. Milestone 1 build (2026-12-28)

**Asked for:** config, database, identity, registry, the gate, seed script, unit tests.

**Caught during the build:** the AI's first impersonation test changed the `from`
field *after* signing. That is tampering, and it meant the gate could not name the
real signer. A real impersonator signs a message that already claims the victim's id.
The test was corrected to do that, and the gate then named the forger as designed.
The gate code itself did not change.
