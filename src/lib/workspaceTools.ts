import type { NodeKind, Topology } from './types';

const KIND_ORDER: Record<NodeKind, number> = {
  client: 0,
  gateway: 1,
  service: 2,
  cache: 3,
  queue: 4,
  database: 5,
  external: 6,
};

export interface LayoutPosition { x: number; y: number }

/**
 * Arrange a topology in dependency layers, entry points on the left and
 * each dependency to the right of the components that need it.
 *
 * Depth is the longest path from any client or graph source. A depth-first
 * walk ignores back edges, so a cycle reachable from an entry point still
 * layers cleanly. Nodes only reachable through a disconnected cycle have no
 * honest depth, so they share one final column instead of being dropped or
 * sent into an unbounded relaxation loop.
 */
export function autoLayoutPositions(
  topology: Topology,
  center = { x: 550, y: 320 },
  spacing = { x: 280, y: 130 },
): Map<string, LayoutPosition> {
  const positions = new Map<string, LayoutPosition>();
  if (topology.nodes.length === 0) return positions;

  const ids = new Set(topology.nodes.map((n) => n.id));
  const outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>(topology.nodes.map((n) => [n.id, 0]));
  for (const edge of topology.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target) continue;
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }

  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  let visits = 0;
  // Longest-path layering can revisit a node when a longer route appears.
  // The cap is generous for editor-sized graphs and guarantees termination
  // even if a future edge shape defeats the visiting-set cycle guard.
  const visitCap = Math.max(100, topology.nodes.length * topology.nodes.length * 4);

  const visit = (id: string, candidate: number) => {
    if (visiting.has(id) || visits >= visitCap) return;
    if ((depth.get(id) ?? -1) >= candidate) return;
    visits += 1;
    depth.set(id, candidate);
    visiting.add(id);
    for (const next of outgoing.get(id) ?? []) visit(next, candidate + 1);
    visiting.delete(id);
  };

  const roots = topology.nodes.filter(
    (n) => n.kind === 'client' || (indegree.get(n.id) ?? 0) === 0,
  );
  for (const root of roots) visit(root.id, 0);

  const reachedDepth = depth.size > 0 ? Math.max(...depth.values()) : -1;
  const leftoverDepth = reachedDepth + 1;
  for (const node of topology.nodes) {
    if (!depth.has(node.id)) depth.set(node.id, leftoverDepth);
  }

  const columns = new Map<number, Topology['nodes']>();
  for (const node of topology.nodes) {
    const d = depth.get(node.id) ?? leftoverDepth;
    columns.set(d, [...(columns.get(d) ?? []), node]);
  }

  const depths = [...columns.keys()].sort((a, b) => a - b);
  depths.forEach((d, columnIndex) => {
    const column = [...(columns.get(d) ?? [])].sort((a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
      || a.label.localeCompare(b.label)
      || a.id.localeCompare(b.id));
    const x = center.x + (columnIndex - (depths.length - 1) / 2) * spacing.x;
    column.forEach((node, rowIndex) => {
      positions.set(node.id, {
        x: Math.round(x),
        y: Math.round(center.y + (rowIndex - (column.length - 1) / 2) * spacing.y),
      });
    });
  });

  return positions;
}

/**
 * Small subsequence fuzzy matcher for the command palette. Returns null when
 * the query is not a subsequence of the text. Higher is better: consecutive
 * runs, word starts, and early matches score more, long text scores less.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  // Code points, not UTF-16 units, so emoji in names remain searchable.
  const t = [...text.toLowerCase()];
  let score = 0;
  let ti = 0;
  let previousMatched = false;
  for (const ch of q) {
    if (ch === ' ') { previousMatched = false; continue; }
    let found = -1;
    for (let i = ti; i < t.length; i += 1) {
      if (t[i] === ch) { found = i; break; }
    }
    if (found === -1) return null;
    score += 10;
    if (previousMatched) score += 14;
    if (found === 0 || /[\s\-_/]/.test(t[found - 1])) score += 12;
    score -= Math.min(8, found - ti);
    ti = found + 1;
    previousMatched = true;
  }
  return score - Math.floor(t.length / 24);
}

export function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'faultline';
}
