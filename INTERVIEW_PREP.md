# Faultline — Interview Preparation

## 30-second explanation

"Faultline is a failure-cascade simulator for software architectures. You
model your system — services, databases, caches, queues — with replicas,
capacity and load, then knock out one component. It runs hundreds of seeded
Monte Carlo simulations of the failure propagating through dependencies and
reports a resilience score, blast radius, outage cost, and a ranked list of
fixes. It's chaos engineering on paper: the argument before the incident."

## Two-minute walkthrough

1. **Problem**: teams know which component worries them but can't quantify
   what falls with it, so resilience work is prioritised by anecdote.
2. **Model**: directed dependency graph; failure travels to dependents in
   BFS waves; per-node failure probability from coupling (sync/async),
   headroom, replicas and component kind.
3. **Evidence**: Monte Carlo with a seeded PRNG — failure frequency per node,
   expected/p95 blast radius, cost model, median-cascade replay.
4. **Structure**: Tarjan articulation points + Brandes betweenness expose
   single points of failure that simulation alone might miss.
5. **Action**: a recommendation rule engine ranks fixes by estimated score gain.
6. **Product**: Next.js + TypeScript, SQLite via Node's built-in driver,
   scrypt auth with server-side sessions, drag-and-drop SVG topology editor,
   autosave, run history, JSON export, Docker, 25 automated tests.

## Architecture decisions worth defending

- **Pure simulation engine** (`src/lib/simulation.ts`, zero framework imports):
  deterministic, unit-testable, reusable in a worker or CLI later.
- **SQLite with JSON documents** for topology/result: always read/written
  whole; relational columns only for identity/ownership/ordering. No native
  dependencies because Node ships the driver.
- **Server-side sessions, hashed tokens**: revocable, nothing sensitive in
  the cookie, database leak doesn't yield usable tokens.
- **404 instead of 403** for other users' projects: existence isn't leaked.
- **Seeded PRNG (mulberry32)**: reproducibility beats statistical glamour;
  a result shown in a review can be re-run exactly.
- **Hand-rolled SVG canvas** instead of a graph library: full control of the
  visual language, keyboard access, and zero dependency weight.

## Hard problems and how they were solved

1. **Making replicas matter honestly.** If intensity = "fraction of replicas
   killed", adding replicas to the origin never helps — so the top
   recommendation would be a lie. Fix: intensity is event severity and
   replicas are spread across failure domains, so loss scales as
   `replicas · intensity^1.4 · 0.78`. A test asserts the score improves.
2. **Calibrating probabilities** so directional truths hold: database death
   hurts more than cache death, async protects, saturated nodes tip first.
   Each truth is a test, so tuning can't silently break the model.
3. **Simulating what the user sees**: autosave is debounced, so Run first
   flushes the pending save, then simulates server-side from stored state.
4. **Median cascade replay**: hundreds of runs, but the user replays one —
   the run whose blast radius is closest to the median, with per-event
   probability and a human-readable reason.

## Security & performance talking points

scrypt + constant-time compare; hashed session tokens; per-user scoping on
every query; server-side validation with topology caps bounding compute;
fixed-window rate limits; security headers; static landing; ~113 kB workspace
JS; 2000-run simulations finish server-side in well under a second.

## Trade-offs (say these before they ask)

- Probabilities are calibrated for **relative** comparison, not absolute
  prediction. The UI and docs say so.
- In-memory rate limiting and SQLite are single-node choices; the data layer
  boundary (`server.ts`) is where Postgres/Redis would slot in.
- JSON documents trade query flexibility for simplicity — correct here
  because topologies are never queried field-by-field.

## 20 interview questions, with answers

1. **Why Monte Carlo instead of one simulation?** One run is an anecdote
   shaped by luck. Frequencies and p95 turn it into evidence and expose
   tail risk a single run hides.
2. **How does failure propagate?** Reverse dependency edges, BFS waves.
   Stress aggregates from hurt dependencies; sync coupling transmits ~5×
   more stress than async.
3. **What's headroom and why does it matter?** Spare capacity fraction.
   It absorbs retry storms and failover load; near-zero headroom is how
   partial failures become total ones.
4. **Articulation points — algorithm and complexity?** Tarjan DFS with
   discovery times and low-link values, O(V+E). Removing one splits the graph.
5. **Betweenness?** Brandes' algorithm, O(V·E) unweighted. High betweenness
   = many dependency paths secretly route through one component.
6. **Why a seeded PRNG?** Reproducibility for reviews/tests; mulberry32 is
   tiny, fast, and good enough for simulation (not cryptography — that's
   `node:crypto` elsewhere).
7. **How do you prevent one user reading another's project?** Every query
   filters by `user_id`; misses return 404. Covered by a manual isolation test.
8. **Password storage?** scrypt, per-user salt, 64-byte output,
   `timingSafeEqual`. Never plaintext, never reversible.
9. **Session design?** Random 32-byte token in an HttpOnly SameSite cookie;
   only its keyed SHA-256 hash is stored; server-side revocation on logout.
10. **Why SQLite?** Single-node product, zero-ops, one-file backup, built
    into Node. The schema migrates cleanly to Postgres when needed.
11. **Why JSON columns?** Topology/result are whole documents; relational
    columns handle ownership and ordering. Validated on every write.
12. **How is the resilience score computed?** `100·(1 − 0.82·meanBlast −
    0.18·p95Blast)`, blast being criticality-weighted share down.
13. **What stops abuse of the simulation endpoint?** Auth, per-user rate
    limit, input ranges, and topology caps (60 nodes/160 edges) bounding CPU.
14. **How does autosave avoid data loss/races?** Debounced PUT of the whole
    topology; Run flushes first; last-write-wins is acceptable for a
    single-user editor and stated as such.
15. **Accessibility on a canvas?** Nodes are focusable SVG buttons with
    aria-labels and Enter/Space selection; replay has a native range input;
    reduced-motion is respected.
16. **How would you scale this?** Postgres + Redis sessions/rate limits,
    engine in a worker queue, CDN for static pages. Engine is pure, so it
    moves without changes.
17. **How would you validate the model?** Directional-truth tests now;
    calibration against published incident postmortems next; A/B the
    recommendation gains against re-simulation.
18. **Biggest limitation?** Probabilities are judgement-calibrated, not
    learned from real incident data. It's a decision aid, labelled as one.
19. **Why not a graph library?** Visual identity, keyboard support and
    bundle size. The canvas is ~200 lines of SVG with pointer events.
20. **What would you build next?** Import from docker-compose/K8s manifests,
    AZ-aware failure domains, side-by-side run comparison, shareable reports.

## Resume bullets (accurate — use as-is)

- Built Faultline, a failure-cascade simulator (Next.js, TypeScript, SQLite)
  that models service topologies and runs seeded Monte Carlo simulations
  (up to 2,000 runs) to compute resilience scores, blast radius and outage cost.
- Implemented graph analysis (Tarjan articulation points, Brandes
  betweenness) and a recommendation engine ranking resilience fixes by
  estimated impact.
- Shipped a drag-and-drop SVG topology editor with wave-by-wave cascade
  replay, scrypt auth with server-side sessions, per-user data isolation,
  rate limiting, Docker deployment and 25 automated tests.

## System design diagram

```
┌────────────┐   HTTPS/JSON   ┌──────────────────────────────┐
│  Browser   │ ─────────────► │  Next.js (single process)    │
│  landing   │                │  ├─ static pages             │
│  workspace │ ◄───────────── │  ├─ /api route handlers      │
└────────────┘                │  ├─ simulation engine (pure) │
                              │  └─ data layer (server.ts)   │
                              └──────────────┬───────────────┘
                                             │ node:sqlite (WAL)
                                      ┌──────▼───────┐
                                      │ faultline.db │
                                      │ users        │
                                      │ sessions     │
                                      │ projects     │
                                      │ runs         │
                                      └──────────────┘
```
