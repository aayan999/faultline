import { describe, expect, it } from 'vitest';
import { autoLayoutPositions, fuzzyScore, slugify } from '@/lib/workspaceTools';
import type { NodeKind, Topology } from '@/lib/types';

function node(id: string, kind: NodeKind, label = id) {
  return {
    id, label, kind, x: 0, y: 0,
    replicas: 1, capacity: 100, load: 10, criticality: 3,
  };
}

describe('autoLayoutPositions', () => {
  it('layers by longest dependency path, entry on the left, centered', () => {
    const topology: Topology = {
      nodes: [
        node('web', 'client', 'Web'),
        node('api', 'gateway', 'API'),
        node('svc', 'service', 'Orders'),
        node('db', 'database', 'Postgres'),
        node('cache', 'cache', 'Redis'),
      ],
      edges: [
        { id: '1', source: 'web', target: 'api', sync: true },
        { id: '2', source: 'api', target: 'svc', sync: true },
        { id: '3', source: 'svc', target: 'db', sync: true },
        { id: '4', source: 'svc', target: 'cache', sync: true },
        // A shortcut edge must not pull the database into a shallower layer.
        { id: '5', source: 'api', target: 'db', sync: true },
      ],
    };
    const pos = autoLayoutPositions(topology);
    expect(pos.get('web')!.x).toBeLessThan(pos.get('api')!.x);
    expect(pos.get('api')!.x).toBeLessThan(pos.get('svc')!.x);
    expect(pos.get('db')!.x).toBe(pos.get('cache')!.x);
    expect(pos.get('db')!.x - pos.get('svc')!.x).toBe(280);
    // Four columns centered on x=550, two-node column centered on y=320.
    expect((pos.get('web')!.x + pos.get('db')!.x) / 2).toBe(550);
    expect((pos.get('cache')!.y + pos.get('db')!.y) / 2).toBe(320);
    // Cache sorts above database within the shared column.
    expect(pos.get('cache')!.y).toBeLessThan(pos.get('db')!.y);
  });

  it('puts a disconnected cycle in one final column and terminates', () => {
    const topology: Topology = {
      nodes: [
        node('web', 'client', 'Web'),
        node('api', 'service', 'API'),
        node('a', 'service', 'Alpha'),
        node('b', 'service', 'Beta'),
      ],
      edges: [
        { id: '1', source: 'web', target: 'api', sync: true },
        { id: '2', source: 'a', target: 'b', sync: true },
        { id: '3', source: 'b', target: 'a', sync: true },
      ],
    };
    const pos = autoLayoutPositions(topology);
    expect(pos.size).toBe(4);
    expect(pos.get('a')!.x).toBe(pos.get('b')!.x);
    expect(pos.get('a')!.x).toBeGreaterThan(pos.get('api')!.x);
    expect(pos.get('a')!.y).not.toBe(pos.get('b')!.y);
  });

  it('handles an empty topology', () => {
    expect(autoLayoutPositions({ nodes: [], edges: [] }).size).toBe(0);
  });
});

describe('fuzzyScore', () => {
  it('matches subsequences and rejects non-matches', () => {
    expect(fuzzyScore('layout', 'Auto-layout diagram')).not.toBeNull();
    expect(fuzzyScore('al', 'Auto-layout diagram')).not.toBeNull();
    expect(fuzzyScore('xyz', 'Auto-layout diagram')).toBeNull();
    expect(fuzzyScore('', 'anything')).toBe(0);
  });

  it('ranks word starts and consecutive runs higher', () => {
    const strong = fuzzyScore('run', 'Run the cascade')!;
    const weak = fuzzyScore('run', 'Forum navigation')!;
    expect(strong).toBeGreaterThan(weak);
  });
});

describe('slugify', () => {
  it('makes download-safe filenames', () => {
    expect(slugify('Commerce Platform!')).toBe('commerce-platform');
    expect(slugify('  Payments / Ledger  ')).toBe('payments-ledger');
    expect(slugify('!!!')).toBe('faultline');
  });
});
