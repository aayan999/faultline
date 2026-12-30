# Faultline API

Base: same origin. JSON everywhere. Auth is an HttpOnly session cookie
(`faultline_session`) set by register/login. Errors are `{ "error": "..." }`
with a matching HTTP status.

## Auth

| Method | Path | Body | Success | Notes |
|---|---|---|---|---|
| POST | `/api/auth/register` | `{name, email, password}` | `{user}` + cookie | Seeds a starter project. 409 if email exists. Rate-limited. |
| POST | `/api/auth/login` | `{email, password}` | `{user}` + cookie | 401 on bad credentials (same message either way). Rate-limited per email. |
| POST | `/api/auth/logout` | none | `{ok:true}` | Revokes the server-side session. |
| GET | `/api/auth/me` | none | `{user}` | 401 when signed out. |

## Projects

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/api/projects` | none | `{projects}` newest-updated first, caller's only |
| POST | `/api/projects` | `{templateId}` or `{name, description, topology}` | 201 `{project}` |
| GET | `/api/projects/:id` | none | `{project}`; 404 if not yours |
| PUT | `/api/projects/:id` | any of `{name, description, topology}` | `{project}`; topology fully validated |
| DELETE | `/api/projects/:id` | none | `{ok:true}`; runs cascade-delete |
| GET | `/api/projects/:id/export` | none | JSON file download: project + up to 50 runs |

Topology shape: `{nodes: [{id,label,kind,x,y,replicas,capacity,load,criticality}],
edges: [{id,source,target,sync}]}` where edge `source` depends on `target`.
Kinds: `client | gateway | service | database | cache | queue | external`.
Limits: 60 nodes, 160 edges, replicas 1–50, criticality 1–5, no self-edges,
no dangling edges.

## Simulations

| Method | Path | Body | Success |
|---|---|---|---|
| POST | `/api/projects/:id/runs` | `{originId, intensity 0–1, runs 25–2000, durationMinutes, costPerMinute, seed}` | 201 `{run}` with full result; rate-limited 60/min/user |
| GET | `/api/projects/:id/runs` | none | `{runs}` latest 20 |

Result: `{input, originLabel, resilienceScore, expectedBlastRadius,
p95BlastRadius, expectedCost, p95Cost, timeline[], maxWave, nodeRisks[],
recommendations[], articulationPoints[], ranAt}`. Deterministic per seed.

## Health

`GET /api/health` → `{status:"ok", service:"faultline"}` (503 if the DB is unreachable).
