# CLAUDE.md — Engineering Guardrails

## How We Work Together
- **One milestone at a time.** Build each milestone to high demo quality, then STOP and wait for my explicit "approved" before starting the next.
- **Zero-friction local run.** The full app, 3-agent demo, and all 3 runnable attacks must work offline with `npm install && npm start` (no required external API keys, no Docker).
- **Clean, readable JavaScript.** Use Node.js + Express + SQLite (or clean persistent JSON store) and a polished, modern single-page dashboard (HTML + clean CSS/Tailwind CDN + vanilla JS). Keep modules clean and readable—no unnecessary frameworks or dead code.
- **Centralized knobs.** Put all tunable rules (trust weights, decay/penalties, Sybil caps, permission scopes) in `src/config.js` so I can modify them live during a 15-minute interview.
- **Think boldly on design, stay disciplined on scope.** Propose strong security/trust mechanisms and a standout bonus feature, and clearly note what we're leaving out and why.

## Required Handoff After Every Milestone
After finishing any milestone, STOP and give me:
1. **Files created/changed** (1-line purpose each).
2. **Plain-English walkthrough** (5 bullets explaining how it works and why).
3. **Verification command** I can run right now to test it.
4. **1 edge case or tradeoff** you noticed so I can decide whether to adjust it.