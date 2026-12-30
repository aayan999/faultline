# Faultline: Architecture

## System shape

A single Next.js (App Router) application: React Server Components for the
landing/auth shells, one client workspace, and route handlers as the API.
Storage is dual-driver behind one async query interface (`src/lib/db.ts`).
When `DATABASE_URL` is set, as it is in production on Vercel, the app uses
Neon Postgres through the serverless HTTP driver, so accounts, topologies,
and runs persist across deploys and instances. Without it, local and
Docker runs keep SQLite via Node's built-in driver (`node:sqlite`): one
file, no native modules, reproducible anywhere Node 24 runs. SQL is
written once in a shared dialect with `?` placeholders; the Postgres
driver translates placeholders and `INSERT OR IGNORE` at the boundary.

```
Browser
  ├─ /            Landing (static) + animated cascade demo (client island)
  ├─ /login, /register
  └─ /app         Workspace (client): canvas editor, simulate, inspect, history
        │  fetch JSON
Next.js route handlers  (/api/*)
  ├─ auth/*       register, login, logout, me, oauth/[provider] + callback
  ├─ projects     CRUD + templates
  ├─ projects/[id]/runs    run simulation, list history
  ├─ projects/[id]/export  JSON report
  └─ health
        │
src/lib/server.ts   data layer: sessions, rate limiting, seed
src/lib/db.ts       dual-driver storage: Neon Postgres or SQLite
src/lib/simulation.ts  pure engine: cascade, Monte Carlo, graph analysis
src/lib/templates.ts   surveyed starter topologies
src/lib/types.ts       shared contracts (client + server + tests)
```

The simulation engine is **pure and framework-free**: same topology + same
seed ⇒ same result, in the browser, on the server, or in a test. That is what
makes the numbers reproducible in an interview.

## The cascade model

- Edge `A → B` = "A depends on B". Failure propagates to *dependents*
  (reverse edges), wave by wave (BFS layers).
- Origin: replicas lost ∝ intensity^1.4 × 0.78, replicas are assumed spread
  across failure domains, so redundancy genuinely blunts even total events.
  Surviving replicas ⇒ *degraded*; none ⇒ *down*.
- Each wave, a healthy dependent aggregates stress from hurt dependencies
  (down = 1.0, degraded = 0.55; sync coupling = 1.0, async = 0.18), then
  rolls against
  `p = 1.08 · stress · (1 − 0.55·headroom) · (1 − 0.65·kindBuffer) / (0.72 + 0.28·replicas) + overload`,
  clamped to [0.01, 0.97]. Kind buffers: queue 0.82, cache 0.55, gateway
  0.35, client 0.30, service 0.15, external 0.10, database 0.05.
- Hurt nodes lose replicas in proportion to stress; some survive degraded and
  propagate a weaker shock.
- Blast radius per run = criticality-weighted share down (degraded counts 0.4).
- Monte Carlo: N runs with a seeded mulberry32 PRNG (`seed + i·7919`).
  Reported: mean blast, p95 blast, mean/p95 cost
  (`blast × duration × costPerMinute`), per-node down/degraded frequency,
  and the median run's event timeline for replay.
- Resilience score = `round(100 · (1 − 0.82·meanBlast − 0.18·p95Blast))` -
  mostly the expected case, with a tail-risk tax.

Graph analysis alongside: **Tarjan articulation points** (structural single
points of failure) and **Brandes betweenness** (components every dependency
path runs through), both O(V·E)-class and trivial at ≤60 nodes.

Recommendations are a rule engine over the topology + Monte Carlo evidence:
articulation-point SPOFs, single-replica critical nodes, headroom < 20%,
nodes falling in >45% of runs, sync coupling to third parties, and hot
databases without a cache. Ranked by estimated score gain, capped at six.

## Database schema

```sql
users    (id PK, name, email UNIQUE, password_hash, created_at)
oauth_accounts (provider + provider_user_id PK, user_id FK, created_at)
sessions (token_hash PK, user_id FK→users ON DELETE CASCADE, expires_at, created_at)
projects (id PK, user_id FK, name, description, topology JSON, created_at, updated_at)
runs     (id PK, project_id FK, user_id FK, result JSON, created_at)
schema_migrations (version PK, applied_at)
-- indexes: sessions(user_id), projects(user_id, updated_at DESC), runs(project_id, created_at DESC)
```

Topology and result are JSON documents: they are always read/written whole,
versioned by the app, and validated on every write (`validateTopology`).
Relational columns carry identity, ownership and ordering, the parts queries
actually filter on. WAL mode + foreign keys on. Migration is idempotent DDL
on first use, recorded in `schema_migrations`.

## Security

- Passwords: scrypt (64-byte, per-user salt), constant-time comparison.
  OAuth-only accounts carry a sentinel hash that never verifies, so
  password login fails closed for them.
- OAuth: Google and GitHub authorization-code flow with a provider-bound
  state nonce in an HttpOnly cookie (10 minutes). Codes are exchanged
  server-side; the client secret never reaches the browser. Accounts
  resolve by stored identity first, then link by provider-verified email
  only (GitHub requires a verified primary email, Google requires
  `email_verified`), else create. A provider is offered only when both
  its env vars are set. All failures redirect to a generic login error.
- Sessions: signed self-contained tokens (payload + HMAC) with a keyed
  SHA-256 revocation record in the database, checked on every request so
  logout revokes immediately; HttpOnly, SameSite=Lax cookies, Secure in
  production (`COOKIE_SECURE=0` opts out for plain-http self-hosting),
  14-day expiry. Without `SESSION_SECRET`, production falls back to a
  per-process random secret rather than a known one.
- CSRF: SameSite=Lax cookies plus an Origin check on every
  state-changing API route (cross-origin POST/PUT/DELETE rejected).
- Authorization: every project/run query is scoped by `user_id`; another
  user's project returns 404 (existence is not leaked). Verified by test.
- Validation: server-side on every input (names, email shape, topology
  invariants, simulation ranges); topology caps (60 nodes / 160 edges) bound
  simulation cost.
- Rate limiting: fixed-window per email/IP for auth (including OAuth
  start/callback), per user for simulation runs (in-memory per instance;
  documented as such).
- Headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy`, HSTS, and an enforcing CSP for
  frame/base/object/form directives. The full CSP is report-only: Next.js
  hydration and the inline theme script need `unsafe-inline` today, and
  nonce plumbing would make the static landing page dynamic.
- Error messages are generic where detail would leak account existence
  or internals. No secrets in the repo; `.env.example` documents every
  variable.

## Performance

- Landing is static; workspace JS ≈ 113 kB first load.
- 2000 Monte Carlo runs on an 11-node topology complete in well under a
  second server-side; the cap and node limit keep worst cases bounded.
- Canvas is one SVG; drag updates are local state with debounced autosave
  (650 ms), and simulation flushes pending saves first so the server always
  simulates exactly what the user sees.

## Scaling path (honest)

Production storage already runs on Neon Postgres with the same schema;
schema creation and demo seeding are idempotent (`CREATE TABLE IF NOT
EXISTS`, deterministic demo ids, `ON CONFLICT DO NOTHING`), so concurrent
cold starts are safe. Remaining scaling steps: rate limiting to a shared
store such as Redis (it is in-memory per instance today), and the engine
in a worker queue for very large topologies. The pure-engine boundary
makes those deployment changes, not rewrites.

## Testing

Vitest, 77 tests: RNG determinism, headroom maths, articulation points,
betweenness sanity, simulation reproducibility, directional truths (database
death hurts more than cache death; async protects; replicas help; partial
intensity degrades), cost maths, recommendation presence, topology validation,
password hashing, rate limiting, driver selection, SQL translation,
OAuth state/config/linking/profile parsing with mocked provider fetch,
origin checks and cookie flags. Plus a Playwright-core E2E/screenshot script
and manual API smoke tests (auth, isolation, export, invalid input).
