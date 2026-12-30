# Development Log

Built autonomously overnight, 29–30 December 2026, from a single brief:
surprise the owner with a complete, production-quality product. No spoilers
were shared during the build; this log is the honest record.

## Phase 1 — Discovery
Brainstormed 15 product ideas (webhook lab, rate-limiter lab, SLO burn alerts,
migration linter, trace viewer, and more — full table in PRD.md). Selected the
failure-cascade simulator: real decision value, graph algorithms, Monte Carlo,
and a canvas with a signature interaction.

## Phase 2 — Strategy & architecture
Wrote the PRD and architecture first. Key decisions: Next.js + TypeScript,
SQLite through Node's built-in driver (zero native dependencies), a pure
framework-free simulation engine, server-side sessions, JSON documents for
topology/result with relational ownership columns.

## Phase 3 — Creative direction
Explored three directions (topographic survey, mission control, blueprint).
Chose the survey: paper, ink, vermilion, Fraunces + Archivo + IBM Plex Mono,
contour rings as blast radius, a fault crack as the mark. Zero gradients,
zero glass, zero fake stats.

## Phase 4 — Backend
Schema + idempotent migration, scrypt auth, hashed session tokens, per-user
scoping (404 for other users' projects), validation, rate limiting, demo seed
with three surveyed topologies, export endpoint, health endpoint.

## Phase 5 — Frontend
Landing with a living cascade demo, auth screens, and the three-column
workspace: project index, drag-and-drop SVG topology editor (7 component
kinds, link mode, sync/async toggles), simulate/inspect/history panels,
autosave with visible save state, toasts, empty states, custom 404.

## Phase 6 — Motion
Signature 1: landing cascade — failure walks wave by wave with shock rings
and a falling score. Signature 2: scrubbable median-cascade replay on the
user's own topology with an event log. Supporting: headline line-rises,
scroll reveals, traffic dashes, score-dial sweep, marquee. Reduced-motion
respected throughout.

## Phase 7 — Integration & tuning
First calibration was too gentle (database death scored 73/100 and adding
replicas to the origin did not help — the top recommendation would have been
a lie). Reworked intensity as event severity with failure-domain-spread
replicas, strengthened coupling, and locked the directional truths in as
tests. Final: commerce database failure scores 62, blank-canvas database 37,
async coupling and replicas measurably protect.

## Phase 8 — Testing & security review
25 Vitest tests (engine determinism, graph algorithms, directional truths,
validation, password hashing, rate limiting). API smoke tests: demo login,
project list order, simulation result, unauthenticated 401, cross-user 404,
invalid input errors, export 200, all pages 200/404 as expected.
Caught and fixed by smoke test: `/app` returned 500 because SQLite rows have
a null prototype and React Server Components reject them — `currentUser`
now returns a plain object.

## Phase 9 — Visual QA (honest limitation)
A Playwright-core E2E + screenshot script is included
(`scripts/screenshots.mjs`) and doubles as a smoke test. In the build
environment the bundled Chromium refused to launch and downloading a browser
needed an approval that timed out, so screenshots could not be captured
overnight. Visual refinement was done by static review (layout maths,
overflow, label truncation, responsive breakpoints). Run the script locally
with any system Chrome/Chromium to capture the eight shots.

## Phase 10 — Documentation & delivery
README, PRD, ARCHITECTURE, DESIGN_SYSTEM, API reference, INTERVIEW_PREP
(20 Q&A, resume bullets), MORNING_SURPRISE, Dockerfile + compose,
`.env.example`, seed/reset scripts. Production build verified; typecheck and
tests green. Nothing deployed, nothing pushed, no money spent.

## Verified vs not verified
- Verified: typecheck, 25/25 tests, production build, server boot, demo seed,
  auth flow, simulation numbers, data isolation, export, page status codes.
- Not verified: Docker image build (no Docker in the build environment),
  browser screenshots (above), real-device touch behaviour.
