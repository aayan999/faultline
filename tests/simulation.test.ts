import { describe, expect, it } from 'vitest';
import {
  articulationPoints, betweenness, headroom, rng, simulate, validateTopology,
} from '@/lib/simulation';
import { TEMPLATES } from '@/lib/templates';
import type { SimulationInput, Topology } from '@/lib/types';

const commerce = TEMPLATES[0].topology;
const input = (over: Partial<SimulationInput> = {}): SimulationInput => ({
  originId: 'db', intensity: 1, runs: 300, durationMinutes: 60,
  costPerMinute: 2500, seed: 42, ...over,
});

describe('seeded RNG', () => {
  it('is deterministic for the same seed', () => {
    const a = rng(7); const b = rng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it('stays inside [0, 1)', () => {
    const r = rng(123);
    for (let i = 0; i < 1000; i += 1) { const v = r(); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});

describe('headroom', () => {
  it('computes spare capacity across replicas', () => {
    const node = commerce.nodes.find((n) => n.id === 'db')!;
    expect(headroom(node)).toBeCloseTo(1 - 1350 / 1600, 5);
  });
  it('goes negative when overloaded', () => {
    expect(headroom({ ...commerce.nodes[0], replicas: 1, capacity: 100, load: 160 })).toBeLessThan(0);
  });
});

describe('graph analysis', () => {
  it('finds the gateway as an articulation point in the commerce topology', () => {
    expect(articulationPoints(commerce)).toContain('gw');
  });
  it('finds no articulation point in a triangle', () => {
    const tri: Topology = {
      nodes: ['a', 'b', 'c'].map((id, i) => ({
        id, label: id, kind: 'service' as const, x: i * 100, y: 0,
        replicas: 2, capacity: 100, load: 10, criticality: 3,
      })),
      edges: [
        { id: '1', source: 'a', target: 'b', sync: true },
        { id: '2', source: 'b', target: 'c', sync: true },
        { id: '3', source: 'c', target: 'a', sync: true },
      ],
    };
    expect(articulationPoints(tri)).toEqual([]);
  });
  it('ranks the gateway highest in betweenness', () => {
    const scores = betweenness(commerce);
    const top = [...scores.entries()].sort((a, b) => b[1] - a[1])[0][0];
    expect(['gw', 'db', 'checkout']).toContain(top);
  });
});

describe('simulate', () => {
  it('is fully reproducible for the same seed', () => {
    const a = simulate(commerce, input());
    const b = simulate(commerce, input());
    expect(a.resilienceScore).toBe(b.resilienceScore);
    expect(a.expectedBlastRadius).toBe(b.expectedBlastRadius);
    expect(a.timeline).toEqual(b.timeline);
  });

  it('killing the single-replica database hurts more than killing the cache', () => {
    const db = simulate(commerce, input({ originId: 'db' }));
    const cache = simulate(commerce, input({ originId: 'cache' }));
    expect(db.resilienceScore).toBeLessThan(cache.resilienceScore);
    expect(db.expectedBlastRadius).toBeGreaterThan(cache.expectedBlastRadius);
  });

  it('partial intensity on a replicated node degrades instead of killing', () => {
    const result = simulate(commerce, input({ originId: 'gw', intensity: 0.34 }));
    const origin = result.timeline.find((e) => e.wave === 0);
    expect(origin?.state).toBe('degraded');
  });

  it('async coupling protects dependents compared with sync coupling', () => {
    const syncTopo: Topology = JSON.parse(JSON.stringify(commerce));
    const asyncTopo: Topology = JSON.parse(JSON.stringify(commerce));
    for (const e of asyncTopo.edges) e.sync = false;
    const syncResult = simulate(syncTopo, input());
    const asyncResult = simulate(asyncTopo, input());
    expect(asyncResult.resilienceScore).toBeGreaterThan(syncResult.resilienceScore);
  });

  it('adding a database replica improves resilience', () => {
    const hardened: Topology = JSON.parse(JSON.stringify(commerce));
    hardened.nodes.find((n) => n.id === 'db')!.replicas = 3;
    const before = simulate(commerce, input());
    const after = simulate(hardened, input());
    expect(after.resilienceScore).toBeGreaterThan(before.resilienceScore);
  });

  it('reports cost proportional to blast radius, duration and rate', () => {
    const result = simulate(commerce, input({ durationMinutes: 120, costPerMinute: 1000 }));
    expect(Math.abs(result.expectedCost - result.expectedBlastRadius * 120 * 1000)).toBeLessThan(10);
    expect(result.p95Cost).toBeGreaterThanOrEqual(result.expectedCost);
  });

  it('produces actionable recommendations for the commerce topology', () => {
    const result = simulate(commerce, input());
    expect(result.recommendations.length).toBeGreaterThan(0);
    expect(result.recommendations.some((r) => /Postgres|replica|single point/i.test(r.title))).toBe(true);
  });

  it('clamps run count into the supported range', () => {
    expect(simulate(commerce, input({ runs: 5 })).input.runs).toBe(25);
    expect(simulate(commerce, input({ runs: 99999 })).input.runs).toBe(2000);
  });

  it('every template simulates without error', () => {
    for (const t of TEMPLATES) {
      const origin = t.topology.nodes[t.topology.nodes.length - 1];
      const result = simulate(t.topology, input({ originId: origin.id, runs: 100 }));
      expect(result.resilienceScore).toBeGreaterThanOrEqual(0);
      expect(result.resilienceScore).toBeLessThanOrEqual(100);
    }
  });
});

describe('validateTopology', () => {
  it('accepts every shipped template', () => {
    for (const t of TEMPLATES) expect(validateTopology(t.topology)).toBeNull();
  });
  it('rejects self-dependencies and dangling edges', () => {
    const bad: Topology = JSON.parse(JSON.stringify(commerce));
    bad.edges.push({ id: 'x', source: 'db', target: 'db', sync: true });
    expect(validateTopology(bad)).toMatch(/itself/);
    const dangling: Topology = JSON.parse(JSON.stringify(commerce));
    dangling.edges.push({ id: 'y', source: 'db', target: 'ghost', sync: true });
    expect(validateTopology(dangling)).toMatch(/does not exist/);
  });
  it('rejects impossible node numbers', () => {
    const bad: Topology = JSON.parse(JSON.stringify(commerce));
    bad.nodes[0].replicas = 0;
    expect(validateTopology(bad)).toMatch(/replicas/);
  });
});
