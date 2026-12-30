import { describe, expect, it } from 'vitest';
import {
  articulationPoints, betweenness, clamp, headroom, rng, sanitizeTopology,
  simulate, validateTopology,
} from '@/lib/simulation';
import { autoLayoutPositions, fuzzyScore, slugify } from '@/lib/workspaceTools';
import type { NodeKind, SimulationInput, Topology, TopoNode } from '@/lib/types';

const node = (id: string, over: Partial<TopoNode> = {}): TopoNode => ({
  id, label: id, kind: 'service', x: 0, y: 0,
  replicas: 1, capacity: 100, load: 10, criticality: 3, ...over,
});
const topo = (nodes: TopoNode[], edges: Topology['edges'] = []): Topology => ({ nodes, edges });
const input = (over: Partial<SimulationInput> = {}): SimulationInput => ({
  originId: 'a', intensity: 1, runs: 100, durationMinutes: 60,
  costPerMinute: 100, seed: 42, ...over,
});
const edge = (id: string, source: string, target: string, sync = true) => ({ id, source, target, sync });

describe('engine edge cases', () => {
  it('single node down means score 0 and full blast radius', () => {
    const r = simulate(topo([node('a')]), input());
    expect(r.resilienceScore).toBe(0);
    expect(r.expectedBlastRadius).toBe(1);
    expect(r.expectedCost).toBe(6000);
  });

  it('two nodes with no edge: failure stays local', () => {
    const r = simulate(topo([node('a'), node('b', { criticality: 5 })]), input());
    expect(r.nodeRisks.find((x) => x.nodeId === 'b')!.downFrequency).toBe(0);
    expect(r.timeline).toHaveLength(1);
  });

  it('origin with no dependents hurts nobody else', () => {
    const t = topo([node('a'), node('b')], [edge('1', 'a', 'b')]);
    const r = simulate(t, input({ originId: 'a' }));
    expect(r.nodeRisks.find((x) => x.nodeId === 'b')!.downFrequency).toBe(0);
  });

  it('client origin does not cascade into its dependencies', () => {
    const t = topo(
      [node('a', { kind: 'client' }), node('b', { kind: 'database' })],
      [edge('1', 'a', 'b')],
    );
    const r = simulate(t, input());
    expect(r.nodeRisks.find((x) => x.nodeId === 'b')!.downFrequency).toBe(0);
  });

  it('intensity 0 is no failure at all', () => {
    const r = simulate(topo([node('a', { replicas: 3 })]), input({ intensity: 0 }));
    expect(r.resilienceScore).toBe(100);
    expect(r.timeline).toEqual([]);
    expect(r.expectedCost).toBe(0);
  });

  it('survives NaN and infinite inputs without NaN outputs', () => {
    const t = topo([node('a'), node('b')], [edge('1', 'b', 'a')]);
    for (const over of [
      { runs: NaN }, { intensity: NaN }, { durationMinutes: NaN },
      { costPerMinute: NaN }, { seed: NaN }, { runs: Infinity },
      { intensity: 5 }, { intensity: -1 }, { costPerMinute: -100 },
      { durationMinutes: -30 }, { runs: 1 }, { runs: 0 },
    ]) {
      const r = simulate(t, input(over));
      expect(Number.isFinite(r.resilienceScore)).toBe(true);
      expect(r.resilienceScore).toBeGreaterThanOrEqual(0);
      expect(r.resilienceScore).toBeLessThanOrEqual(100);
      expect(r.expectedCost).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(r.expectedCost)).toBe(true);
      expect(r.expectedBlastRadius).toBeGreaterThanOrEqual(0);
      expect(r.expectedBlastRadius).toBeLessThanOrEqual(1);
    }
  });

  it('cycles terminate and stay in bounds', () => {
    const t = topo(
      [node('a'), node('b'), node('c')],
      [edge('1', 'a', 'b'), edge('2', 'b', 'c'), edge('3', 'c', 'a')],
    );
    const r = simulate(t, input({ runs: 500 }));
    expect(r.maxWave).toBeLessThanOrEqual(24);
    expect(r.resilienceScore).toBeGreaterThanOrEqual(0);
  });

  it('duplicate edges do not double-count stress or break graph analysis', () => {
    const single = topo([node('a'), node('b')], [edge('1', 'b', 'a')]);
    const doubled = topo([node('a'), node('b')], [edge('1', 'b', 'a'), edge('2', 'b', 'a')]);
    expect(simulate(doubled, input()).expectedBlastRadius)
      .toBe(simulate(single, input()).expectedBlastRadius);
    expect(articulationPoints(doubled)).toEqual(articulationPoints(single));
    expect(betweenness(doubled).get('a')).toBe(betweenness(single).get('a'));
  });

  it('self-loop is inert in the engine', () => {
    const t = topo([node('a'), node('b')], [edge('1', 'a', 'a'), edge('2', 'b', 'a')]);
    expect(() => simulate(t, input())).not.toThrow();
    expect(articulationPoints(t)).toEqual([]);
  });

  it('extreme node numbers stay finite', () => {
    const t = topo([
      node('a', { replicas: 50, capacity: 1_000_000, load: 0, criticality: 5 }),
      node('b', { replicas: 1, capacity: 1, load: 1_000_000, criticality: 1 }),
    ], [edge('1', 'b', 'a')]);
    const r = simulate(t, input());
    expect(r.nodeRisks.every((x) => Number.isFinite(x.headroom))).toBe(true);
    expect(headroom(t.nodes[1])).toBe(-1);
    expect(headroom(node('z', { capacity: 0, load: 0, replicas: 0 }))).toBe(1);
  });

  it('all-async topology barely propagates', () => {
    const nodes = [node('a', { kind: 'database' }), node('b'), node('c', { kind: 'client' })];
    const asyncT = topo(nodes, [edge('1', 'b', 'a', false), edge('2', 'c', 'b', false)]);
    const syncT = topo(nodes, [edge('1', 'b', 'a'), edge('2', 'c', 'b')]);
    expect(simulate(asyncT, input()).resilienceScore)
      .toBeGreaterThan(simulate(syncT, input()).resilienceScore);
  });

  it('120-node topology at max runs completes quickly', () => {
    const nodes = Array.from({ length: 120 }, (_, i) =>
      node(`n${i}`, { kind: i === 0 ? 'client' : 'service' }));
    const edges: Topology['edges'] = [];
    for (let i = 1; i < 120; i += 1) edges.push(edge(`e${i}`, `n${i - 1}`, `n${i}`));
    const start = Date.now();
    const r = simulate(topo(nodes, edges), input({ originId: 'n119', runs: 2000 }));
    expect(Date.now() - start).toBeLessThan(5000);
    expect(r.resilienceScore).toBeGreaterThanOrEqual(0);
  });

  it('randomized topologies keep every invariant', () => {
    const kinds: NodeKind[] = ['client', 'gateway', 'service', 'database', 'cache', 'queue', 'external'];
    for (let trial = 0; trial < 60; trial += 1) {
      const r = rng(trial * 31 + 7);
      const n = 1 + Math.floor(r() * 25);
      const nodes = Array.from({ length: n }, (_, i) => node(`n${i}`, {
        kind: kinds[Math.floor(r() * kinds.length)],
        replicas: 1 + Math.floor(r() * 8),
        capacity: 1 + Math.floor(r() * 4000),
        load: Math.floor(r() * 6000),
        criticality: 1 + Math.floor(r() * 5),
      }));
      const pairs = new Set<string>();
      const edges: Topology['edges'] = [];
      for (let i = 0; i < n * 2; i += 1) {
        const a = Math.floor(r() * n); const b = Math.floor(r() * n);
        if (a === b || pairs.has(`${a}-${b}`)) continue;
        pairs.add(`${a}-${b}`);
        edges.push(edge(`e${edges.length}`, `n${a}`, `n${b}`, r() < 0.7));
      }
      const t = topo(nodes, edges);
      expect(validateTopology(t)).toBeNull();
      const result = simulate(t, input({
        originId: `n${Math.floor(r() * n)}`, intensity: r(), runs: 200,
      }));
      expect(result.resilienceScore).toBeGreaterThanOrEqual(0);
      expect(result.resilienceScore).toBeLessThanOrEqual(100);
      expect(result.p95BlastRadius).toBeLessThanOrEqual(1);
      expect(result.nodeRisks.every((x) =>
        x.downFrequency + x.degradedFrequency <= 1.0001)).toBe(true);
    }
  });

  it('clamp is NaN-safe', () => {
    expect(clamp(NaN, 25, 2000)).toBe(25);
    expect(clamp(Infinity, 0, 1)).toBe(1);
    expect(clamp(-Infinity, 0, 1)).toBe(0);
  });
});

describe('validateTopology hardening', () => {
  const bad = (t: unknown) => validateTopology(t as Topology);

  it('rejects malformed shapes instead of throwing', () => {
    expect(bad(null)).not.toBeNull();
    expect(bad('nope')).not.toBeNull();
    expect(bad({ nodes: 'x', edges: [] })).not.toBeNull();
    expect(bad({ nodes: [null], edges: [] })).toMatch(/object/);
    expect(bad({ nodes: [node('a')], edges: [null] })).toMatch(/object/);
    expect(bad(topo([]))).toMatch(/at least one/);
  });

  it('type-checks every node field', () => {
    expect(bad(topo([node('a', { label: 123 as never })]))).toMatch(/names/);
    expect(bad(topo([node('a', { label: '   ' })]))).toMatch(/names/);
    expect(bad(topo([node('a', { label: 'x'.repeat(61) })]))).toMatch(/names/);
    expect(bad(topo([node('a', { kind: 'banana' as never })]))).toMatch(/kind/);
    expect(bad(topo([node('a', { x: NaN })]))).toMatch(/position/);
    expect(bad(topo([node('a', { y: Infinity })]))).toMatch(/position/);
    expect(bad(topo([node('a', { replicas: 1.5 })]))).toMatch(/replicas/);
    expect(bad(topo([node('a', { replicas: 51 })]))).toMatch(/replicas/);
    expect(bad(topo([node('a', { capacity: 0 })]))).toMatch(/capacity/);
    expect(bad(topo([node('a', { capacity: NaN })]))).toMatch(/capacity/);
    expect(bad(topo([node('a', { load: -1 })]))).toMatch(/load/);
    expect(bad(topo([node('a', { criticality: 2.5 })]))).toMatch(/criticality/);
    expect(bad(topo([node('a', { criticality: 6 })]))).toMatch(/criticality/);
    expect(bad(topo([node('a'), node('a')]))).toMatch(/unique id/);
  });

  it('type-checks every edge field and rejects duplicates', () => {
    const two = [node('a'), node('b')];
    expect(bad(topo(two, [edge('1', 'a', 'ghost')]))).toMatch(/does not exist/);
    expect(bad(topo(two, [edge('1', 'a', 'a')]))).toMatch(/itself/);
    expect(bad(topo(two, [edge('1', 'a', 'b'), edge('1', 'b', 'a')]))).toMatch(/unique id/);
    expect(bad(topo(two, [edge('1', 'a', 'b'), edge('2', 'a', 'b')]))).toMatch(/already exists/);
    expect(bad(topo(two, [{ id: '1', source: 'a', target: 'b', sync: 'yes' as never }]))).toMatch(/synchronous/);
    expect(bad(topo(two, [{ ...edge('1', 'a', 'b'), label: 'x'.repeat(61) }]))).toMatch(/labels/);
  });

  it('enforces size caps', () => {
    const many = Array.from({ length: 61 }, (_, i) => node(`n${i}`));
    expect(bad(topo(many))).toMatch(/60/);
  });

  it('accepts unicode and emoji labels', () => {
    expect(bad(topo([node('a', { label: 'डेटाबेस 🔥 primary' })]))).toBeNull();
  });

  it('sanitize strips unknown fields before storage', () => {
    const dirty = topo(
      [{ ...node('a'), blob: 'x'.repeat(10_000), admin: true } as TopoNode],
      [{ ...edge('1', 'a', 'a'), payload: 'y' } as never],
    );
    const clean = sanitizeTopology(dirty);
    expect(Object.keys(clean.nodes[0]).sort()).toEqual(
      ['capacity', 'criticality', 'id', 'kind', 'label', 'load', 'replicas', 'x', 'y']);
    expect(JSON.stringify(clean)).not.toContain('blob');
    expect(JSON.stringify(clean)).not.toContain('payload');
  });
});

describe('workspace tools edge cases', () => {
  it('auto-layout handles single node, self-loop and disconnected nodes', () => {
    expect(autoLayoutPositions(topo([node('a')])).size).toBe(1);
    const t = topo([node('a'), node('b'), node('c')],
      [edge('1', 'a', 'a'), edge('2', 'a', 'b')]);
    const pos = autoLayoutPositions(t);
    expect(pos.size).toBe(3);
    for (const p of pos.values()) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });

  it('auto-layout terminates on a reachable cycle', () => {
    const t = topo(
      [node('web', { kind: 'client' }), node('a'), node('b')],
      [edge('1', 'web', 'a'), edge('2', 'a', 'b'), edge('3', 'b', 'a')],
    );
    expect(autoLayoutPositions(t).size).toBe(3);
  });

  it('fuzzyScore handles empty, spaces, unicode and long text', () => {
    expect(fuzzyScore('   ', 'anything')).toBe(0);
    expect(fuzzyScore('run', '')).toBeNull();
    expect(fuzzyScore('🔥', 'fire 🔥 drill')).not.toBeNull();
    expect(fuzzyScore('a'.repeat(500), 'a'.repeat(10))).toBeNull();
    expect(fuzzyScore('RUN', 'run the cascade')).not.toBeNull();
  });

  it('slugify handles unicode, emoji and punctuation-only names', () => {
    expect(slugify('Café Über System')).toBe('cafe-uber-system');
    expect(slugify('🔥🔥🔥')).toBe('faultline');
    expect(slugify('')).toBe('faultline');
    expect(slugify('a--b__c')).toBe('a-b-c');
  });
});
