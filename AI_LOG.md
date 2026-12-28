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

**The most important bug: the audit trail blamed the victim.** When Mallory forged a message
from Orion, the gate rejected it and punished Mallory, but the audit trail listed the event
under Orion, because it copied the name the message claimed. All tests passed. It was
noticed only by looking at a screenshot. The gate now records whoever really signed, the
feed says "Mallory, posing as Orion", and a test covers it.

**Also seen in a screenshot:** report cards showed the word "undefined".

**Caught by the tests:** one new API test was a race that failed under load. The window
for pressing Pause in that test was widened, and the suite was repeated to confirm.

## 8. Milestone 5 build (2026-12-28)

**Asked for:** vouching with a runnable betrayal, a hash-chained audit log with a verify
button, a reset button, and dashboard polish: tabs, a live gate strip, status pills,
counters and thin scrollbars.

**My decision:** patient sockpuppets stay a documented limitation, not a fix. They have to do
real work to gain influence, and it makes a good live change.

**Added by the AI to make the design work:**

| Gap in the request | Addition |
|---|---|
| A vouch made a newcomer eligible, but established agents still outranked it, so it never got work | One trial job ahead of the normal ranking |
| Showing only the betrayal would not show why vouching helps | A second scenario with an honest newcomer |
| A hash chain cannot show that its newest events were deleted | The dashboard sends the last event it saw, and the server must still have it |

**Caught during the build:**

- A new test assumed that repeated betrayals would leave nobody able to vouch. Running 14
  in a row showed that vouchers earn their trust back. The test was wrong, and the finding
  went into the README as a limitation.
- In the browser, the gate strip scrolled out of sight just as an attack report appeared.
  The strip and the tabs now stay in view.
- The event stream test failed because event ids now include part of the hash. That is
  deliberate: after a reset, an old dashboard can tell that the log is a different one.

## 9. Submission material (2026-12-28)

**Asked for:** a one-page proposal, a captioned demo video, and a shorter README.

**What the AI did:** drafted the proposal from this log and fresh attack runs, and recorded
the real dashboard with a script that clicks through it. Before showing a caption that
quotes a trust score, the script checks that the number is on the page. The agents' working
delays were shortened for the video; the results do not depend on them.
