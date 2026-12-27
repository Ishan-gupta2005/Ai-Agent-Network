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

## 4. Milestone 2 build (2026-12-28)

**Asked for:** trust engine, discovery, the three-agent quiz task with deterministic
verification, kill-switch enforcement mid-task, `npm run demo`, and a clean
`explain()` breakdown for any agent's trust.

**Changed from the approved plan, by the AI during the build:**

| Plan | Problem found | Change |
|---|---|---|
| Verified work always has weight 3 | An attacker could register its own fake requester and approve its own work at full weight, bypassing the review defenses | Weight is scaled by the requester's credibility, and is 0 for the same owner, exactly as for reviews |
| A replayed message earns a security strike | A replay carries the victim's signature, so the strike would punish the victim | Replays are rejected with no strike |
| Failed work scored by its quality | Work that was 87% right but rejected could still raise trust | Rejected work counts as quality 0 |

**Caught during the build:** the canary sheets first sat out of order in the pile, so a
cheating grader could have spotted them by position. The pile is now shuffled.

## 5. Milestone 3 build (2026-12-28)

**Asked for:** a dashboard with a live audit feed, profiles, trust breakdowns, Run Task,
pause, kill, resume, global halt, and the rendered report. Priorities: color-coded
real-time events, and an obvious pause-and-recover story.

**AI choices:** Server-Sent Events over polling, and plain CSS over the Tailwind CDN
because a CDN would break the offline rule. Workers now stay busy for 4 seconds, so a
person has time to press Pause.

**How it was checked:** the AI drove the real page in a headless browser with mouse
clicks, then reviewed screenshots. That caught four problems the unit tests could not:
the stepper pointed at the wrong step after a halt, approved agents showed a review
instead of the verdict, the halt message was too long, and an internal code
(`sender_paused`) was shown to the user.

**Also fixed:** if the port was taken, the server printed that it was running when it was
not. It now reports the problem and exits. It also listens on this machine only.

## 6. Decision: Kill is permanent (2026-12-28)

**AI built:** Pause and Kill behaved the same; Kill was only a stronger label. It
suggested keeping Kill reversible, so a misclick in a demo would cost nothing.

**What I changed:** the two must be genuinely different. Pause is reversible and costs
no trust. Kill permanently revokes the agent's key, and the gate refuses anything signed
with it. A Reset Demo button in Milestone 5 covers misclicks.

## 7. Milestone 4 build (2026-12-28)

**Asked for:** three runnable attacks from the command line and the dashboard, with report
cards, plus a way to inspect the real signed envelope behind an event.

**AI choices:** report cards are computed from what happened rather than scripted, and a
test weakens two defenses to prove the cards then admit defeat. A cheating agent keeps
cheating if it is hired again. Kill asks for confirmation in the dashboard.

**Caught by looking at screenshots, not by the tests:** the audit trail listed forged
messages under the victim's name. The gate now records whoever really signed, and the
feed says "Mallory, posing as Orion". Report cards also showed the word "undefined".

**Caught by the tests:** one new API test was a race that failed under load. The window
for pressing Pause in that test was widened, and the suite was repeated to confirm.
