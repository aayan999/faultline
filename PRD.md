# Faultline — Product Requirements

## The problem

Every engineering team has a component they secretly worry about at 3 a.m.
The worry is usually correct and almost never quantified. Chaos-engineering
game days are expensive, production experiments are risky, and architecture
diagrams show boxes and arrows but not *consequences*. So resilience work gets
prioritised by whoever argued loudest in the last postmortem.

Faultline answers, with numbers an engineer can defend: **if this component
fails, what else falls, what does it cost, and which fix buys the most safety?**

## Target users

1. **Backend / platform engineers** preparing a resilience argument for their team.
2. **System-design learners** (students, interview candidates) who want to *feel*
   coupling, headroom and redundancy instead of memorising definitions.
3. **Tech leads** deciding where the next engineering week goes.

## Idea selection (15 candidates, evaluated)

Scored on usefulness, originality, technical depth, portfolio/interview value,
visual potential and overnight feasibility.

| # | Idea | Verdict |
|---|---|---|
| 1 | **Failure-cascade / blast-radius simulator** | **Selected.** Graph algorithms + Monte Carlo + a canvas that begs to be touched. Every interview topic lives here. |
| 2 | Webhook reliability lab (retry schedules, HMAC, dead letters) | Strong, but narrower audience; retry maths less visual. |
| 3 | Incident timeline replay from pasted logs | Parsing real logs reliably overnight is a trap. |
| 4 | Rate-limiter design lab (token bucket vs sliding window) | Great teaching tool; thinner product story. |
| 5 | Cache-stampede simulator | One phenomenon, not a product. |
| 6 | Queue backpressure simulator | Same — a chapter, not a book. |
| 7 | SLO error-budget burn-alert lab | Valuable; mostly charts, weak interaction. |
| 8 | Database index advisor from query plans | Needs real query plans to be credible. |
| 9 | Schema-migration risk linter (DDL analysis) | Useful CLI; poor visual ceiling. |
| 10 | Config / env drift checker across environments | Real pain; security-sensitive, demo-hostile. |
| 11 | Dependency-upgrade risk analyser | Needs a vulnerability dataset to mean anything. |
| 12 | Cron failure simulator (DST, overlaps, missed runs) | Charming, small. |
| 13 | Idempotency-key playground | A blog post with buttons. |
| 14 | Distributed-trace waterfall from OTel JSON | Visual, but a viewer, not a decision tool. |
| 15 | Feature-flag blast-radius simulator | Close cousin of the winner; flags are one input, topology is the whole system. |

Faultline won because it is the only candidate that is simultaneously a real
decision tool, a graph-theory showcase, a Monte Carlo engine, and a canvas
with a signature interaction (the wave replay).

## Core workflow (must be flawless)

1. Land → understand the product from the animated cascade in under 10 seconds.
2. Sign in (demo in one click) → a realistic topology is already there.
3. Pick an origin → run → watch the replay → read score, blast radius, cost.
4. Read the ranked fix list → apply one fix in the editor → re-run → score moves.
5. Save automatically; history keeps every run; export a JSON report.

## Functional requirements

- Auth: register / login / logout, scrypt-hashed passwords, server-side
  sessions in HttpOnly cookies, rate-limited auth and simulation endpoints.
- Projects: CRUD, search, templates (commerce, chat, payments, blank),
  per-user isolation (other users' projects return 404, not 403).
- Topology editor: drag components; add 7 kinds; link dependencies; toggle
  sync/async; edit replicas, capacity, load, criticality; autosave.
- Simulation: origin, intensity, Monte Carlo runs (25–2000), outage duration,
  cost per minute, deterministic seed; persisted run history.
- Results: resilience score, expected/p95 blast radius and cost, per-node
  failure frequency, articulation points, betweenness, recommendations,
  scrubbable median-cascade replay.
- Export: JSON report download.

## Non-goals

- Real infrastructure discovery (no cloud scanning), live chaos injection,
  multi-user collaboration, billing. The model informs decisions; it does not
  touch production.

## Success criteria

- A first-time user completes a cascade within 2 minutes of landing.
- Applying the top recommendation measurably improves the score on re-run.
- Every number on screen can be explained from inputs the user set.
- The project survives an interview: architecture, algorithms, trade-offs and
  limitations all have honest answers (see INTERVIEW_PREP.md).

## Future roadmap

- Import topology from docker-compose / Kubernetes manifests.
- Failure-domain modelling (AZ-aware replica placement).
- Side-by-side run comparison with score deltas per change.
- Shareable read-only report links; team workspaces.
- Calibrate probabilities against published incident datasets.
