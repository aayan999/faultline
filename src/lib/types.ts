export type NodeKind = 'client' | 'gateway' | 'service' | 'database' | 'cache' | 'queue' | 'external';

export interface TopoNode {
  id: string;
  label: string;
  kind: NodeKind;
  x: number;
  y: number;
  /** Number of running copies. 1 means a single point of failure. */
  replicas: number;
  /** Requests per second one replica can serve. */
  capacity: number;
  /** Baseline requests per second arriving at this node. */
  load: number;
  /** 1 (cosmetic) to 5 (revenue stops without it). */
  criticality: number;
}

export interface TopoEdge {
  id: string;
  /** The dependent: source calls / needs target. */
  source: string;
  /** The dependency. */
  target: string;
  /** Synchronous calls propagate failure hard; async (queue-mediated) barely. */
  sync: boolean;
  label?: string;
}

export interface Topology {
  nodes: TopoNode[];
  edges: TopoEdge[];
}

export interface Project {
  id: string;
  name: string;
  description: string;
  topology: Topology;
  createdAt: string;
  updatedAt: string;
}

export interface SimulationInput {
  originId: string;
  /** 0..1 — severity of the originating event. Replicas spread across failure domains blunt it. */
  intensity: number;
  /** Monte Carlo repetitions, 25..2000. */
  runs: number;
  durationMinutes: number;
  costPerMinute: number;
  seed: number;
}

export type NodeState = 'healthy' | 'degraded' | 'down';

export interface CascadeEvent {
  wave: number;
  nodeId: string;
  state: Exclude<NodeState, 'healthy'>;
  probability: number;
  reason: string;
}

export interface NodeRisk {
  nodeId: string;
  label: string;
  kind: NodeKind;
  /** Fraction of Monte Carlo runs in which this node ended down. */
  downFrequency: number;
  degradedFrequency: number;
  headroom: number;
  isArticulation: boolean;
  betweenness: number;
}

export interface Recommendation {
  id: string;
  severity: 'critical' | 'high' | 'medium';
  title: string;
  detail: string;
  nodeId?: string;
  /** Estimated resilience-score gain if applied, in points. */
  estimatedGain: number;
}

export interface SimulationResult {
  input: SimulationInput;
  originLabel: string;
  /** 0..100. 100 = the failure stays exactly where it started. */
  resilienceScore: number;
  expectedBlastRadius: number; // 0..1 criticality-weighted share down
  p95BlastRadius: number;
  expectedCost: number;
  p95Cost: number;
  /** One representative (median) cascade, wave by wave, for replay. */
  timeline: CascadeEvent[];
  maxWave: number;
  nodeRisks: NodeRisk[];
  recommendations: Recommendation[];
  articulationPoints: string[];
  ranAt: string;
}

export interface SavedRun {
  id: string;
  projectId: string;
  result: SimulationResult;
  createdAt: string;
}

export const KIND_META: Record<NodeKind, { label: string; blurb: string }> = {
  client: { label: 'Client', blurb: 'Browsers, mobile apps, partner traffic' },
  gateway: { label: 'Gateway', blurb: 'API gateway, load balancer, edge' },
  service: { label: 'Service', blurb: 'Your own deployable unit' },
  database: { label: 'Database', blurb: 'Primary store, source of truth' },
  cache: { label: 'Cache', blurb: 'Redis-style read buffer' },
  queue: { label: 'Queue', blurb: 'Async buffer that absorbs shocks' },
  external: { label: 'External', blurb: 'Third-party API you do not control' },
};
