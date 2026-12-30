import type {
  CascadeEvent, NodeRisk, NodeState, Recommendation, SimulationInput,
  SimulationResult, Topology, TopoNode,
} from './types';

/**
 * Faultline simulation core.
 *
 * Model, in plain words:
 *  - An edge A -> B means "A depends on B". Failure therefore travels
 *    backwards along edges, from a dependency to its dependents.
 *  - The origin loses a fraction of its replicas (intensity). If copies
 *    remain it is *degraded*; if none remain it is *down*.
 *  - Each wave, every still-healthy dependent of a hurt node rolls against
 *    a failure probability shaped by four things an engineer actually
 *    controls: synchronous vs async coupling, spare capacity (headroom),
 *    replica count, and the inherent buffering of queues and caches.
 *  - One run is a story. Hundreds of seeded Monte Carlo runs are evidence:
 *    per-node failure frequency, expected and p95 blast radius, and a
 *    criticality-weighted resilience score.
 *
 * Everything here is pure and deterministic for a given seed, so a result
 * shown in an interview can be reproduced exactly.
 */

/** mulberry32 — tiny, fast, seedable PRNG. Determinism beats cleverness here. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** Fraction of provisioned capacity still spare at baseline load. */
export function headroom(node: TopoNode): number {
  const provisioned = Math.max(1, node.capacity * node.replicas);
  return clamp(1 - node.load / provisioned, -1, 1);
}

const KIND_BUFFER: Record<TopoNode['kind'], number> = {
  // How much of an upstream shock this kind absorbs before it falls over.
  queue: 0.82, cache: 0.55, gateway: 0.35, client: 0.3,
  service: 0.15, database: 0.05, external: 0.1,
};

/** Dependents of each node: who gets hurt when this node is hurt. */
export function dependentsOf(topology: Topology): Map<string, { nodeId: string; sync: boolean }[]> {
  const map = new Map<string, { nodeId: string; sync: boolean }[]>();
  for (const n of topology.nodes) map.set(n.id, []);
  for (const e of topology.edges) {
    if (map.has(e.target) && map.has(e.source)) map.get(e.target)!.push({ nodeId: e.source, sync: e.sync });
  }
  return map;
}

interface RunOutcome {
  states: Map<string, NodeState>;
  events: CascadeEvent[];
  blastRadius: number;
  maxWave: number;
}

function runOnce(topology: Topology, input: SimulationInput, rand: () => number): RunOutcome {
  const byId = new Map(topology.nodes.map((n) => [n.id, n]));
  const dependents = dependentsOf(topology);
  const states = new Map<string, NodeState>(topology.nodes.map((n) => [n.id, 'healthy']));
  const events: CascadeEvent[] = [];
  const origin = byId.get(input.originId);
  if (!origin) return { states, events, blastRadius: 0, maxWave: 0 };

  // Replicas are assumed spread across failure domains, so even a total
  // event (one AZ, one bad deploy ring) rarely takes every copy at once.
  const replicasLost = Math.max(1, Math.round(origin.replicas * Math.pow(clamp(input.intensity, 0.05, 1), 1.4) * 0.78));
  const originDown = replicasLost >= origin.replicas;
  states.set(origin.id, originDown ? 'down' : 'degraded');
  events.push({
    wave: 0, nodeId: origin.id, state: originDown ? 'down' : 'degraded', probability: 1,
    reason: originDown
      ? `All ${origin.replicas} replica${origin.replicas > 1 ? 's' : ''} lost at t=0`
      : `${replicasLost} of ${origin.replicas} replicas lost at t=0`,
  });

  let frontier = [origin.id];
  let wave = 0;
  const stressed = new Set<string>();

  while (frontier.length > 0 && wave < 24) {
    wave += 1;
    const next: string[] = [];
    // Aggregate stress per dependent from everything hurt in earlier waves.
    const stress = new Map<string, { amount: number; from: string[] }>();
    for (const hurtId of frontier) {
      const severity = states.get(hurtId) === 'down' ? 1 : 0.55;
      for (const dep of dependents.get(hurtId) ?? []) {
        if (states.get(dep.nodeId) !== 'healthy') continue;
        const coupling = dep.sync ? 1 : 0.18;
        const entry = stress.get(dep.nodeId) ?? { amount: 0, from: [] };
        entry.amount += severity * coupling;
        entry.from.push(byId.get(hurtId)?.label ?? hurtId);
        stress.set(dep.nodeId, entry);
      }
    }
    for (const [nodeId, s] of stress) {
      const node = byId.get(nodeId)!;
      const spare = Math.max(0, headroom(node));
      const overload = headroom(node) < 0 ? Math.min(0.5, -headroom(node)) : 0;
      let p = 1.08 * clamp(s.amount, 0, 1.6);
      p *= 1 - spare * 0.55;                    // headroom absorbs retries and failover load
      p *= 1 - KIND_BUFFER[node.kind] * 0.65;    // queues/caches buffer, databases do not
      p /= 0.72 + 0.28 * node.replicas;            // replicas dilute, never eliminate
      p += overload;                            // already saturated nodes tip easily
      p = clamp(p, 0.01, 0.97);
      stressed.add(nodeId);
      if (rand() < p) {
        // Hurt nodes lose replicas in proportion to the shock; some survive degraded.
        const lost = Math.max(1, Math.round(node.replicas * clamp(s.amount, 0.25, 1) * (0.62 + rand() * 0.62)));
        const down = lost >= node.replicas;
        states.set(nodeId, down ? 'down' : 'degraded');
        events.push({
          wave, nodeId, state: down ? 'down' : 'degraded', probability: Number(p.toFixed(3)),
          reason: down
            ? `Cascade from ${s.from.join(', ')} took every replica`
            : `Cascade from ${s.from.join(', ')} left ${node.replicas - lost} of ${node.replicas} replicas`,
        });
        next.push(nodeId);
      }
    }
    frontier = next;
  }

  const totalWeight = topology.nodes.reduce((sum, n) => sum + n.criticality, 0) || 1;
  let hurtWeight = 0;
  for (const n of topology.nodes) {
    const st = states.get(n.id);
    if (st === 'down') hurtWeight += n.criticality;
    else if (st === 'degraded') hurtWeight += n.criticality * 0.4;
  }
  void stressed;
  return { states, events, blastRadius: hurtWeight / totalWeight, maxWave: wave };
}

/** Tarjan articulation points on the undirected view: remove one, graph splits. */
export function articulationPoints(topology: Topology): string[] {
  const adj = new Map<string, string[]>(topology.nodes.map((n) => [n.id, []]));
  for (const e of topology.edges) {
    if (adj.has(e.source) && adj.has(e.target)) {
      adj.get(e.source)!.push(e.target);
      adj.get(e.target)!.push(e.source);
    }
  }
  const disc = new Map<string, number>();
  const low = new Map<string, number>();
  const result = new Set<string>();
  let time = 0;
  const dfs = (u: string, parent: string | null) => {
    time += 1; disc.set(u, time); low.set(u, time);
    let children = 0;
    for (const v of adj.get(u) ?? []) {
      if (!disc.has(v)) {
        children += 1;
        dfs(v, u);
        low.set(u, Math.min(low.get(u)!, low.get(v)!));
        if (parent === null && children > 1) result.add(u);
        if (parent !== null && low.get(v)! >= disc.get(u)!) result.add(u);
      } else if (v !== parent) {
        low.set(u, Math.min(low.get(u)!, disc.get(v)!));
      }
    }
  };
  for (const n of topology.nodes) if (!disc.has(n.id)) dfs(n.id, null);
  return [...result];
}

/** Brandes betweenness on the directed dependency graph (graphs here are small). */
export function betweenness(topology: Topology): Map<string, number> {
  const ids = topology.nodes.map((n) => n.id);
  const adj = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of topology.edges) if (adj.has(e.source) && adj.has(e.target)) adj.get(e.source)!.push(e.target);
  const cb = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const s of ids) {
    const stack: string[] = [];
    const pred = new Map<string, string[]>(ids.map((id) => [id, []]));
    const sigma = new Map<string, number>(ids.map((id) => [id, 0]));
    const dist = new Map<string, number>(ids.map((id) => [id, -1]));
    sigma.set(s, 1); dist.set(s, 0);
    const queue = [s];
    while (queue.length) {
      const v = queue.shift()!;
      stack.push(v);
      for (const w of adj.get(v) ?? []) {
        if (dist.get(w)! < 0) { dist.set(w, dist.get(v)! + 1); queue.push(w); }
        if (dist.get(w) === dist.get(v)! + 1) { sigma.set(w, sigma.get(w)! + sigma.get(v)!); pred.get(w)!.push(v); }
      }
    }
    const delta = new Map<string, number>(ids.map((id) => [id, 0]));
    while (stack.length) {
      const w = stack.pop()!;
      for (const v of pred.get(w) ?? []) {
        delta.set(v, delta.get(v)! + (sigma.get(v)! / Math.max(1, sigma.get(w)!)) * (1 + delta.get(w)!));
      }
      if (w !== s) cb.set(w, cb.get(w)! + delta.get(w)!);
    }
  }
  const max = Math.max(1, ...cb.values());
  for (const [k, v] of cb) cb.set(k, v / max);
  return cb;
}

function buildRecommendations(
  topology: Topology, risks: NodeRisk[], articulation: Set<string>, originId: string,
): Recommendation[] {
  const recs: Recommendation[] = [];
  const byId = new Map(topology.nodes.map((n) => [n.id, n]));
  const riskById = new Map(risks.map((r) => [r.nodeId, r]));

  for (const node of topology.nodes) {
    const risk = riskById.get(node.id);
    if (articulation.has(node.id) && node.criticality >= 3 && node.kind !== 'client') {
      recs.push({
        id: `spof-${node.id}`, severity: node.replicas === 1 ? 'critical' : 'high', nodeId: node.id,
        title: `${node.label} is a structural single point of failure`,
        detail: `Removing ${node.label} splits the topology in two. Every path between those halves runs through it, so its failure is never local. Add a parallel path or a second instance behind the gateway.`,
        estimatedGain: node.replicas === 1 ? 14 : 8,
      });
    }
    if (node.replicas === 1 && node.criticality >= 4 && node.kind !== 'client' && node.kind !== 'external') {
      recs.push({
        id: `replica-${node.id}`, severity: 'critical', nodeId: node.id,
        title: `Give ${node.label} a second replica`,
        detail: `A criticality-${node.criticality} ${node.kind} on one copy means any deploy, OOM kill or AZ event is a full outage. One more replica converts most of those into a degraded minute.`,
        estimatedGain: 12,
      });
    }
    if (headroom(node) < 0.2 && node.kind !== 'client' && node.kind !== 'external') {
      recs.push({
        id: `headroom-${node.id}`, severity: headroom(node) < 0 ? 'critical' : 'high', nodeId: node.id,
        title: `${node.label} runs with ${Math.max(0, Math.round(headroom(node) * 100))}% spare capacity`,
        detail: `At ${node.load} req/s against ${node.capacity * node.replicas} req/s provisioned, ${node.label} has nothing left to absorb retry storms or failover traffic. Scale out or shed load before it tips.`,
        estimatedGain: 9,
      });
    }
    if (risk && node.id !== originId && risk.downFrequency > 0.45 && node.criticality >= 3) {
      recs.push({
        id: `harden-${node.id}`, severity: 'high', nodeId: node.id,
        title: `${node.label} falls in ${Math.round(risk.downFrequency * 100)}% of cascades`,
        detail: `Across the Monte Carlo runs this node is the most reliable domino. Timeouts, a circuit breaker and bulkheaded thread pools here stop the cascade from travelling further.`,
        estimatedGain: 10,
      });
    }
  }

  for (const edge of topology.edges) {
    const target = byId.get(edge.target);
    const source = byId.get(edge.source);
    if (!target || !source || !edge.sync) continue;
    if (target.kind === 'external' && source.criticality >= 3) {
      recs.push({
        id: `decouple-${edge.id}`, severity: 'high', nodeId: source.id,
        title: `Decouple ${source.label} from ${target.label}`,
        detail: `${source.label} waits synchronously on a third party you do not control. A queue, an outbox, or a cached fallback turns their outage into your delay instead of your downtime.`,
        estimatedGain: 8,
      });
    }
    if (target.kind === 'database' && source.kind === 'service') {
      const hasCache = topology.nodes.some((n) => n.kind === 'cache' &&
        topology.edges.some((e) => e.source === source.id && e.target === n.id));
      if (!hasCache && target.load > target.capacity * target.replicas * 0.55) {
        recs.push({
          id: `cache-${edge.id}`, severity: 'medium', nodeId: target.id,
          title: `Put a cache in front of ${target.label}`,
          detail: `${target.label} is past half its provisioned throughput and every read lands on it directly. A cache absorbs the read spike that follows any partial failure.`,
          estimatedGain: 6,
        });
      }
    }
  }

  const seen = new Set<string>();
  return recs
    .filter((r) => (seen.has(r.title) ? false : (seen.add(r.title), true)))
    .sort((a, b) => b.estimatedGain - a.estimatedGain)
    .slice(0, 6);
}

export function simulate(topology: Topology, input: SimulationInput): SimulationResult {
  const runs = Math.round(clamp(input.runs, 25, 2000));
  const outcomes: RunOutcome[] = [];
  const downCount = new Map<string, number>();
  const degradedCount = new Map<string, number>();
  for (let i = 0; i < runs; i += 1) {
    const outcome = runOnce(topology, input, rng(input.seed + i * 7919));
    outcomes.push(outcome);
    for (const [id, st] of outcome.states) {
      if (st === 'down') downCount.set(id, (downCount.get(id) ?? 0) + 1);
      if (st === 'degraded') degradedCount.set(id, (degradedCount.get(id) ?? 0) + 1);
    }
  }
  const blasts = outcomes.map((o) => o.blastRadius).sort((a, b) => a - b);
  const expected = blasts.reduce((s, v) => s + v, 0) / blasts.length;
  const p95 = blasts[Math.min(blasts.length - 1, Math.floor(blasts.length * 0.95))];
  const median = outcomes.reduce((best, o) =>
    Math.abs(o.blastRadius - blasts[Math.floor(blasts.length / 2)]) <
    Math.abs(best.blastRadius - blasts[Math.floor(blasts.length / 2)]) ? o : best, outcomes[0]);

  const articulation = articulationPoints(topology);
  const articulationSet = new Set(articulation);
  const betw = betweenness(topology);
  const nodeRisks: NodeRisk[] = topology.nodes.map((n) => ({
    nodeId: n.id, label: n.label, kind: n.kind,
    downFrequency: (downCount.get(n.id) ?? 0) / runs,
    degradedFrequency: (degradedCount.get(n.id) ?? 0) / runs,
    headroom: headroom(n),
    isArticulation: articulationSet.has(n.id),
    betweenness: betw.get(n.id) ?? 0,
  })).sort((a, b) => b.downFrequency - a.downFrequency);

  const origin = topology.nodes.find((n) => n.id === input.originId);
  return {
    input: { ...input, runs },
    originLabel: origin?.label ?? 'Unknown',
    resilienceScore: Math.round(clamp(1 - expected * 0.82 - p95 * 0.18) * 100),
    expectedBlastRadius: Number(expected.toFixed(4)),
    p95BlastRadius: Number(p95.toFixed(4)),
    expectedCost: Math.round(expected * input.durationMinutes * input.costPerMinute),
    p95Cost: Math.round(p95 * input.durationMinutes * input.costPerMinute),
    timeline: median.events,
    maxWave: median.maxWave,
    nodeRisks,
    recommendations: buildRecommendations(topology, nodeRisks, articulationSet, input.originId),
    articulationPoints: articulation,
    ranAt: new Date().toISOString(),
  };
}

export function validateTopology(topology: Topology): string | null {
  if (!topology || !Array.isArray(topology.nodes) || !Array.isArray(topology.edges)) return 'Topology must contain nodes and edges.';
  if (topology.nodes.length === 0) return 'Add at least one component.';
  if (topology.nodes.length > 60) return 'Topologies are capped at 60 components.';
  if (topology.edges.length > 160) return 'Topologies are capped at 160 connections.';
  const ids = new Set<string>();
  for (const n of topology.nodes) {
    if (!n.id || ids.has(n.id)) return 'Every component needs a unique id.';
    ids.add(n.id);
    if (!n.label?.trim() || n.label.length > 60) return 'Component names must be 1 to 60 characters.';
    if (!(n.replicas >= 1 && n.replicas <= 50)) return `${n.label}: replicas must be between 1 and 50.`;
    if (!(n.capacity > 0 && n.capacity <= 1_000_000)) return `${n.label}: capacity must be positive.`;
    if (!(n.load >= 0 && n.load <= 1_000_000)) return `${n.label}: load cannot be negative.`;
    if (!(n.criticality >= 1 && n.criticality <= 5)) return `${n.label}: criticality must be 1 to 5.`;
  }
  for (const e of topology.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) return 'A connection points at a component that does not exist.';
    if (e.source === e.target) return 'A component cannot depend on itself.';
  }
  return null;
}
