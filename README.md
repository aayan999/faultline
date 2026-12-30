# Faultline

[![CI](https://github.com/aayan999/faultline/actions/workflows/ci.yml/badge.svg)](https://github.com/aayan999/faultline/actions/workflows/ci.yml)

**See where your system breaks, before production does.**

**Live demo:** [faultline-sand.vercel.app](https://faultline-sand.vercel.app) ·
demo account `demo@faultline.dev` / `faultline-demo`

![Faultline landing page in dark mode](screenshots/landing-dark.jpg)

![Faultline workspace: Commerce platform cascade, resilience 62](screenshots/workspace-dark.jpg)

![Faultline workspace in light mode](screenshots/workspace-light.jpg)

Faultline is a failure-cascade simulator for real architectures. You model the
system you actually run, services, databases, caches, queues, gateways and the
third parties you depend on, then knock out one component. Faultline replays
the cascade hundreds of times (Monte Carlo), shaped by synchronous vs async
coupling, spare capacity, replica count and component kind, and reports:

- a **resilience score** (0–100) for that failure,
- **expected and p95 blast radius** (criticality-weighted share of the system down),
- the **expected cost** of the outage in rupees,
- **per-component failure frequency** across all runs,
- structural **single points of failure** (articulation points) and betweenness,
- a **ranked fix list**, the replica, queue, cache or circuit breaker that buys
  the most safety first,
- a **wave-by-wave replay** of the median cascade, scrubbable on the topology.

Same seed, same result: every number is reproducible and defensible in a design
review, a postmortem, or an interview.

## Quick start

Requires Node.js 22.5+ (24 recommended). Locally the database is SQLite
via Node's built-in driver, so there are no native dependencies to
compile. In production, setting `DATABASE_URL` switches the same data
layer to Neon Postgres (serverless HTTP driver), so accounts and
topologies persist across deploys.

```bash
npm install
npm run dev        # http://localhost:4317
```

Or production mode:

```bash
npm run build
npm start          # http://localhost:4317
```

Or Docker:

```bash
docker compose up --build   # http://localhost:4317, data on a named volume
```

### Demo account

Seeded automatically on first boot (disable with `SEED_DEMO=0`):

- Email: `demo@faultline.dev`
- Password: `faultline-demo`

It comes with three surveyed systems: a commerce platform, a realtime chat
system and a payments ledger. Registering a fresh account seeds the commerce
platform as a starter.

## The five-minute tour

1. Sign in with the demo account. The **Commerce platform** opens.
2. In **Simulate**, leave the origin on **Postgres primary** and press
   **Run the cascade**. Watch the replay: checkout and catalog fall in wave 1.
3. Read the score (62/100), the blast radius, and the fix list. The first
   recommendation is the honest one: a second database replica.
4. Open **Inspect**, select Postgres, raise replicas to 3, re-run. The score moves.
5. Select Checkout, find its dependency on the payment provider, and flip it
   from sync to async. Re-run with the payment provider as origin. Feel the difference.
6. Drag components around, add a queue, link a dependency, export the report.

## How the model works

An edge `A → B` means "A depends on B", so failure travels **backwards** along
edges, from a dependency to its dependents. The origin loses replicas in
proportion to event intensity (replicas are assumed spread across failure
domains, so even a total event rarely takes every copy). Each wave, every
healthy dependent of a hurt component rolls against a failure probability
shaped by four things an engineer controls:

| Factor | Effect |
|---|---|
| Coupling | Synchronous calls propagate hard; async (queue-mediated) barely |
| Headroom | Spare capacity absorbs retry storms; saturated nodes tip easily |
| Replicas | Dilute the shock, never eliminate it |
| Kind | Queues and caches buffer; databases and third parties do not |

One run is a story. 500 seeded runs are evidence: failure frequencies,
expected/p95 blast radius, and a criticality-weighted resilience score.
Graph analysis (Tarjan articulation points, Brandes betweenness) runs alongside
to expose structural single points of failure. Full detail in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 4317 |
| `npm run build` / `npm start` | Production build / serve |
| `npm test` | Vitest suite (simulation engine, auth, rate limiting) |
| `npm run typecheck` | Strict TypeScript check |
| `npm run db:reset` | Delete the local SQLite database (re-seeds on next boot) |
| `node scripts/screenshots.mjs` | E2E smoke + screenshots (server must be running; needs a system Chromium/Chrome) |

## Configuration

Copy `.env.example` to `.env.local`. Key variables: `DATABASE_URL`
(Postgres in production; unset means local SQLite), `DATABASE_PATH`,
`SESSION_SECRET`, `SEED_DEMO`, `COOKIE_SECURE` (Secure cookies are on in
production by default), and the OAuth pairs `GITHUB_CLIENT_ID` /
`GITHUB_CLIENT_SECRET` and `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
Sign-in supports email/password plus GitHub and Google OAuth; a provider
button appears only when its pair is configured, and accounts link by
provider-verified email.

## Project documents

- [MORNING_SURPRISE.md](MORNING_SURPRISE.md), the reveal and guided demo
- [PRD.md](PRD.md), product requirements and the idea-selection process
- [ARCHITECTURE.md](ARCHITECTURE.md), system design, schema, security
- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md), identity, type, colour, motion
- [docs/API.md](docs/API.md), HTTP API reference
- [INTERVIEW_PREP.md](INTERVIEW_PREP.md), how to explain and defend this project
- [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md), how it was built, honestly

## Honest limitations

- The cascade model is a **decision aid, not a physics engine**. Probabilities
  are calibrated for relative comparison ("which fix helps most?"), not as
  absolute predictions of a specific production incident.
- Production data lives in Neon Postgres; local and Docker runs use a
  SQLite file. Rate limiting is still in-memory per instance, so limits
  are approximate under serverless scaling. A shared store (Redis) is
  the documented next step.
- Screenshots require a local Chromium; the capture script is included and
  doubles as an end-to-end smoke test.
