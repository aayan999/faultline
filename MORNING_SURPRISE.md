# Good morning, Aayan. Meet Faultline.

**See where your system breaks, before production does.**

While you slept, I built you a complete product. Not a demo, not a landing
page with dreams, a working failure-cascade simulator with auth, a topology
editor, a Monte Carlo engine, graph analysis, run history, export, tests and
Docker. It has its own identity, its own voice, and one honest opinion about
your database replicas.

## Launch it (60 seconds)

```bash
cd ~/workspace/overnight-surprise-2026-12-30
npm install
npm run build
npm start
```

Then open **http://localhost:4317**.

Demo account (seeded automatically, three systems waiting):

- Email: `demo@faultline.dev`
- Password: `faultline-demo`

Or register your own account, a starter topology comes with it.
Docker alternative: `docker compose up --build`.

## The five-minute demonstration

1. **Landing page.** Watch the hero for ten seconds. A database dies and the
   failure walks backwards through its dependents, wave by wave, while the
   resilience score falls. That animation is the product in miniature.
2. **Sign in to the demo.** The Commerce platform opens: storefront, gateway,
   catalog, checkout, orders, Redis, one Postgres primary, a queue, and two
   third parties. Drag things around. Click Postgres, one replica,
   criticality 5, 16% headroom. You already know where this goes.
3. **Run the cascade** (origin: Postgres primary, 500 Monte Carlo runs).
   Score: **62/100**. Expected blast radius 33%, worst case 61%, about
   ₹49,564 for a one-hour outage at ₹2,500/minute. Scrub the replay timeline
   under the canvas, checkout and catalog fall in wave 1.
4. **Read the fix list.** First recommendation: a second Postgres replica.
   Apply it in Inspect (replicas 1 → 3), re-run, watch the score move.
   The product's core promise, kept in front of you.
5. **Feel coupling.** Set the origin to Payment provider and run. Then select
   Checkout, flip its payment dependency from sync to async, and run again.
   Same failure, completely different blast radius. That difference is the
   best system-design lesson I know, and now it's a toggle.
6. **Make it yours.** Create the Payments ledger or Realtime chat template,
   or a blank canvas. Add a queue, link dependencies, break your own design,
   export the JSON report. Check History, every run is kept.

## Why this idea

I evaluated 15 candidates (full table in PRD.md): webhook labs, rate-limiter
playgrounds, SLO calculators, migration linters. Faultline won because it is
the only one that is simultaneously a real decision tool for engineers, a
graph-theory and Monte Carlo showcase for interviews, and a canvas with an
interaction you will want to play with twice. It also sits exactly on your
roadmap: backend, distributed systems, system design, the subjects your
2028 placement will be decided on. Every number in it is something you can
defend in a design review, because every probability comes from inputs you set.

## What makes it distinctive

- **Survey identity.** Your architecture read like terrain: contour rings are
  blast radius, the crack is the failure path, vermilion means down, ochre
  means degraded, everywhere, consistently. Paper and ink, editorial serif,
  mono annotations. No gradients, no glass, no purple, no fake stats.
- **Two signature interactions.** The living cascade on the landing page, and
  the scrubbable wave-by-wave replay on your own topology.
- **Evidence, not anecdotes.** 500 seeded Monte Carlo runs per simulation:
  failure frequency per component, expected and p95 blast radius and cost,
  median cascade for replay. Same seed, same result, reproducible.
- **Structure analysis.** Tarjan articulation points find single points of
  failure; Brandes betweenness finds the component every path runs through.
- **A fix list ranked by safety bought**, generated from the topology and the
  simulation evidence, and applying the top fix measurably moves the score.

## Key technical achievements

- Pure, deterministic simulation engine (`src/lib/simulation.ts`) with a
  calibrated cascade model: coupling, headroom, replicas, component kind.
- Next.js + strict TypeScript; dual-driver storage: Neon Postgres in
  production (persistent across deploys), SQLite via Node's built-in
  driver locally, indexed ownership queries either way.
- scrypt password hashing, hashed server-side session tokens in HttpOnly
  cookies, per-user isolation (other users' projects 404), rate limiting,
  server-side validation with compute-bounding caps, security headers.
- Hand-rolled SVG topology editor: drag, link mode, sync/async toggles,
  keyboard-selectable nodes, autosave with visible state.
- Docker + compose, `.env.example`, seed/reset scripts, full doc set.

## Actual test results (verified overnight)

- `npm run typecheck`, clean (strict TypeScript).
- `npm test`, **25/25 passed**: RNG determinism, headroom maths, articulation
  points, betweenness, simulation reproducibility, directional truths
  (database death > cache death; async protects; replicas help), cost maths,
  recommendations, topology validation, password hashing, rate limiting.
- `npm run build`, production build succeeds; landing static, workspace
  113 kB first-load JS.
- Live smoke tests against the production server: health OK, demo login,
  commerce cascade = score 62 / blast 33.04% / p95 61.36% / ₹49,564 expected
  cost, unauthenticated API 401, cross-user project access 404, invalid
  input rejected with clear errors, export 200, all pages 200, unknown
  route 404. One real bug was caught this way (`/app` 500 from SQLite row
  prototypes) and fixed before delivery.

## Known limitations (honest)

- **Screenshots**: the capture script (`scripts/screenshots.mjs`) is included
  and doubles as an E2E smoke test, but the build environment's Chromium
  would not launch and a browser download needed an approval that timed out
  while you slept. Run it locally with any system Chrome to get the eight
  shots. Visual QA overnight was static review, not rendered inspection.
- **Docker** config is provided but the image build was not verified (no
  Docker in the build environment).
- The cascade probabilities are calibrated for **relative comparison**
  ("which fix helps most?"), not absolute prediction of a real incident.
  The docs say so, and so should you in interviews, it's a strength.
- Production data now persists in Neon Postgres; local runs use SQLite.
  Rate limiting is still in-memory per instance. The scaling path is
  documented in ARCHITECTURE.md.

## Suggested next moves

1. Model **BugsaurCode** or **SkillBarter** as a topology and break them.
   That is a portfolio story and an interview story in one.
2. Read INTERVIEW_PREP.md before your next mock, 20 questions, honest
   answers, resume bullets you can use as-is.
3. Capture screenshots, then decide: keep it local, or shall we put it on
   GitHub and Vercel properly (your call, as always, nothing was deployed
   or pushed overnight).

Sleep well spent, I hope. Now go break something safely.
