'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { NodeKind, NodeState, Topology } from '@/lib/types';
import { headroom } from '@/lib/simulation';

export const VIEW_W = 1100;
export const VIEW_H = 640;
const NODE_W = 188;
const NODE_H = 74;
const VB_X = -8;
const VB_W = VIEW_W + 16;

function KindGlyph({ kind, x, y, color }: { kind: NodeKind; x: number; y: number; color: string }) {
  const s = { fill: 'none', style: { stroke: color }, strokeWidth: 1.8 } as const;
  switch (kind) {
    case 'client': return <g transform={`translate(${x},${y})`}><circle r="7" {...s} /><circle r="2.4" style={{ fill: color }} /></g>;
    case 'gateway': return <path d={`M ${x} ${y - 9} L ${x + 9} ${y} L ${x} ${y + 9} L ${x - 9} ${y} Z`} {...s} />;
    case 'database': return (
      <g transform={`translate(${x},${y})`}>
        <ellipse cx="0" cy="-6" rx="8" ry="3.4" {...s} />
        <path d="M -8 -6 V 6 A 8 3.4 0 0 0 8 6 V -6" {...s} />
      </g>);
    case 'cache': return (
      <g transform={`translate(${x},${y})`}>
        <path d="M 2 -10 L -6 1 H 0 L -2 10 L 7 -2 H 1 Z" style={{ fill: color }} />
      </g>);
    case 'queue': return (
      <g transform={`translate(${x},${y})`} style={{ stroke: color }} strokeWidth="2.2" strokeLinecap="round">
        <line x1="-8" y1="-6" x2="8" y2="-6" /><line x1="-8" y1="0" x2="4" y2="0" /><line x1="-8" y1="6" x2="8" y2="6" />
      </g>);
    case 'external': return (
      <path d={`M ${x - 8} ${y - 5} L ${x} ${y - 10} L ${x + 8} ${y - 5} L ${x + 8} ${y + 5} L ${x} ${y + 10} L ${x - 8} ${y + 5} Z`} {...s} />);
    default: return <rect x={x - 8} y={y - 8} width="16" height="16" rx="3" {...s} />;
  }
}

interface Props {
  topology: Topology;
  selectedId: string | null;
  selectedEdgeId: string | null;
  connectFrom: string | null;
  snap: boolean;
  states: Map<string, NodeState>;
  onSelect: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onActivate: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  onDragStart: () => void;
}

interface View { k: number; x: number; y: number }
const FIT: View = { k: 1, x: 0, y: 0 };

export default function TopologyCanvas({
  topology, selectedId, selectedEdgeId, connectFrom, snap, states,
  onSelect, onSelectEdge, onActivate, onMove, onDragStart,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<View>(FIT);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean; sx: number; sy: number } | null>(null);
  const pan = useRef<{ sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  const byId = useMemo(() => new Map(topology.nodes.map((n) => [n.id, n])), [topology.nodes]);

  // Dependency highlighting: hover wins, selection persists otherwise.
  const focusId = hoverId ?? selectedId;
  const neighbors = useMemo(() => {
    if (!focusId) return null;
    const set = new Set<string>([focusId]);
    for (const e of topology.edges) {
      if (e.source === focusId) set.add(e.target);
      if (e.target === focusId) set.add(e.source);
    }
    return set;
  }, [focusId, topology.edges]);

  /** Client pixels to viewBox coordinates, accounting for meet letterboxing. */
  function toViewBox(clientX: number, clientY: number) {
    const rect = svgRef.current!.getBoundingClientRect();
    const scale = Math.min(rect.width / VB_W, rect.height / VIEW_H);
    const ox = (rect.width - VB_W * scale) / 2;
    const oy = (rect.height - VIEW_H * scale) / 2;
    return {
      x: VB_X + (clientX - rect.left - ox) / scale,
      y: (clientY - rect.top - oy) / scale,
      scale,
    };
  }
  function toWorld(clientX: number, clientY: number) {
    const p = toViewBox(clientX, clientY);
    return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k, scale: p.scale };
  }

  function zoomAt(clientX: number, clientY: number, factor: number) {
    const p = toViewBox(clientX, clientY);
    setView((v) => {
      const k = Math.min(2.5, Math.max(0.35, v.k * factor));
      const wx = (p.x - v.x) / v.k;
      const wy = (p.y - v.y) / v.k;
      return { k, x: p.x - wx * k, y: p.y - wy * k };
    });
  }
  function zoomCenter(factor: number) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  }

  // Wheel zoom needs a non-passive listener to stop page scroll.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // zoomAt reads current view through setView updater, safe to bind once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="canvas-stage">
      <svg ref={svgRef} className={`topo-svg ${pan.current ? 'panning' : ''}`}
        viewBox={`${VB_X} 0 ${VB_W} ${VIEW_H}`} preserveAspectRatio="xMidYMid meet"
        role="application"
        aria-label="Topology editor canvas. Select a component to edit it, drag to rearrange, scroll to zoom, drag empty space to pan."
        onPointerMove={(e) => {
          if (pan.current) {
            const dx = e.clientX - pan.current.sx;
            const dy = e.clientY - pan.current.sy;
            if (Math.abs(dx) + Math.abs(dy) > 4) pan.current.moved = true;
            const rect = svgRef.current!.getBoundingClientRect();
            const scale = Math.min(rect.width / VB_W, rect.height / VIEW_H);
            setView((v) => ({ ...v, x: pan.current!.vx + dx / scale, y: pan.current!.vy + dy / scale }));
            return;
          }
          if (!drag.current) return;
          if (Math.abs(e.clientX - drag.current.sx) + Math.abs(e.clientY - drag.current.sy) > 4) {
            if (!drag.current.moved) onDragStart();
            drag.current.moved = true;
          }
          if (!drag.current.moved) return;
          const p = toWorld(e.clientX, e.clientY);
          let x = Math.min(VIEW_W - 98, Math.max(98, p.x - drag.current.dx));
          let y = Math.min(VIEW_H - 42, Math.max(42, p.y - drag.current.dy));
          if (snap) { x = Math.round(x / 20) * 20; y = Math.round(y / 20) * 20; }
          onMove(drag.current.id, Math.round(x), Math.round(y));
        }}
        onPointerUp={() => {
          if (pan.current && !pan.current.moved) { onSelect(null); onSelectEdge(null); }
          pan.current = null;
          if (drag.current && !drag.current.moved) onActivate(drag.current.id);
          drag.current = null;
        }}
        onPointerLeave={() => { setHoverId(null); }}
        onDoubleClick={(e) => {
          if ((e.target as Element).classList?.contains('canvas-bg')) setView(FIT);
        }}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" style={{ fill: 'var(--ws-edge-arrow)' }} />
          </marker>
          <marker id="arrow-hurt" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#e8490f" />
          </marker>
          <marker id="arrow-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" style={{ fill: 'var(--signal)' }} />
          </marker>
        </defs>

        <rect className="canvas-bg" x={VB_X - 400} y={-400} width={VB_W + 800} height={VIEW_H + 800}
          fill="transparent"
          onPointerDown={(e) => {
            pan.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
          }} />

        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {/* survey frame: corner coordinates and edge ticks */}
          <g aria-hidden="true">
            <text className="axis-label" x={12} y={20}>0,0</text>
            <text className="axis-label" x={VIEW_W - 12} y={20} textAnchor="end">{VIEW_W},0</text>
            <text className="axis-label" x={12} y={VIEW_H - 12}>0,{VIEW_H}</text>
            <text className="axis-label" x={VIEW_W - 12} y={VIEW_H - 12} textAnchor="end">{VIEW_W},{VIEW_H}</text>
            {Array.from({ length: 10 }).map((_, i) => (
              <line key={`tx${i}`} x1={(i + 1) * 100} y1={0} x2={(i + 1) * 100} y2={7} style={{ stroke: 'var(--ws-line-strong)' }} strokeWidth="1" />
            ))}
            {Array.from({ length: 5 }).map((_, i) => (
              <line key={`ty${i}`} x1={0} y1={(i + 1) * 100} x2={7} y2={(i + 1) * 100} style={{ stroke: 'var(--ws-line-strong)' }} strokeWidth="1" />
            ))}
            <text className="axis-label" x={VIEW_W / 2} y={20} textAnchor="middle">DEPENDENCY SURVEY · GRID 100</text>
          </g>

          {topology.edges.map((edge) => {
            const a = byId.get(edge.source); const b = byId.get(edge.target);
            if (!a || !b) return null;
            const x1 = a.x + NODE_W / 2; const y1 = a.y;
            const x2 = b.x - NODE_W / 2 - 6; const y2 = b.y;
            const bend = Math.max(40, Math.abs(x2 - x1) / 2.4);
            const hurt = states.get(edge.target) === 'down' && states.get(edge.source) !== 'healthy';
            const selected = edge.id === selectedEdgeId;
            const incident = focusId !== null && (edge.source === focusId || edge.target === focusId);
            const dimmed = focusId !== null && !incident && !selected;
            const d = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
            return (
              <g key={edge.id} className="topo-edge" opacity={dimmed ? 0.18 : 1}>
                <path className={`edge-line ${edge.sync ? 'sync' : ''} ${hurt ? 'hurt' : ''} ${selected ? 'selected' : ''} ${incident ? 'incident' : ''}`}
                  d={d}
                  markerEnd={`url(#${selected ? 'arrow-sel' : hurt ? 'arrow-hurt' : 'arrow'})`}
                  opacity={edge.sync || selected ? 1 : 0.55} />
                <path className="edge-hit" d={d} fill="none" stroke="transparent" strokeWidth={16}
                  style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                  role="button" tabIndex={0}
                  aria-label={`Dependency: ${a.label} depends on ${b.label}, ${edge.sync ? 'synchronous' : 'asynchronous'}. Press Enter to edit.`}
                  onPointerDown={(e) => { e.stopPropagation(); onSelectEdge(edge.id); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectEdge(edge.id); } }} />
                {(Math.abs(x2 - x1) > 110 || selected) && (
                  <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 7} textAnchor="middle"
                    fontSize="9" letterSpacing="2" style={{ fill: selected ? 'var(--signal)' : 'var(--ws-muted)' }}
                    fontFamily="var(--mono)">{edge.sync ? 'SYNC' : 'ASYNC'}</text>
                )}
              </g>
            );
          })}

          {topology.nodes.map((node) => {
            const state = states.get(node.id) ?? 'healthy';
            const selected = node.id === selectedId;
            const connecting = node.id === connectFrom;
            const spare = headroom(node);
            const sparePct = Math.round(Math.max(0, Math.min(1, spare)) * 100);
            const fill = state === 'down' ? 'var(--node-down-fill)' : state === 'degraded' ? 'var(--node-degraded-fill)' : 'var(--node-fill)';
            const stroke = connecting ? 'var(--ochre)' : selected ? 'var(--node-selected)'
              : state === 'down' ? 'var(--signal)' : state === 'degraded' ? 'var(--ochre)' : 'var(--node-stroke)';
            const strip = state === 'down' ? 'var(--signal)' : state === 'degraded' ? 'var(--ochre)' : 'var(--ws-ok)';
            const glyph = state === 'down' ? 'var(--glyph-down)' : state === 'degraded' ? 'var(--glyph-degraded)' : 'var(--glyph)';
            const label = node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label;
            const dimmed = neighbors !== null && !neighbors.has(node.id);
            return (
              <g key={node.id} className="topo-node" transform={`translate(${node.x - NODE_W / 2}, ${node.y - NODE_H / 2})`}
                opacity={dimmed ? 0.32 : 1}
                tabIndex={0} role="button"
                aria-label={`${node.label}, ${node.kind}, ${node.replicas} replicas, criticality ${node.criticality} of 5, state ${state}. Press Enter to select.`}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate(node.id); } }}
                onPointerEnter={() => setHoverId(node.id)}
                onPointerLeave={() => setHoverId((h) => (h === node.id ? null : h))}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const p = toWorld(e.clientX, e.clientY);
                  drag.current = { id: node.id, dx: p.x - node.x, dy: p.y - node.y, moved: false, sx: e.clientX, sy: e.clientY };
                  onSelect(node.id);
                }}>
                {state !== 'healthy' && (
                  <rect x="-6" y="-6" width={NODE_W + 12} height={NODE_H + 12} rx="12" fill="none"
                    stroke={state === 'down' ? '#e8490f' : '#c99327'} strokeWidth="1.3" opacity="0.6">
                    <animate attributeName="opacity" values="0.65;0.12;0.65" dur="1.8s" repeatCount="indefinite" />
                  </rect>
                )}
                <rect className="body" width={NODE_W} height={NODE_H} rx="8"
                  style={{ fill, stroke }} strokeWidth={selected || connecting ? 2 : 1.2} />
                <rect x="0" y="9" width="3" height={NODE_H - 18} rx="1.5" style={{ fill: strip }} />
                <KindGlyph kind={node.kind} x={23} y={19} color={glyph} />
                <text className="node-kind" x={38} y={23}>{node.kind}{connecting ? ' · LINK FROM' : ''}</text>
                <text className="node-crit" x={NODE_W - 12} y={23} textAnchor="end">C{node.criticality}</text>
                <text className="node-label" x={14} y={47}>{label}</text>
                <text className="node-meta" x={14} y={66}>
                  ×{node.replicas} · {node.load}/{node.capacity * node.replicas}
                </text>
                <rect x={118} y={60} width="30" height="4" style={{ fill: 'var(--ws-bg)' }} />
                <rect x={118} y={60} width={Math.max(2, 30 * Math.max(0, Math.min(1, spare)))} height="4"
                  style={{ fill: spare < 0.2 ? 'var(--signal)' : spare < 0.45 ? 'var(--ochre)' : 'var(--ws-ok)' }} />
                <text className="node-meta" x={152} y={66}>{sparePct}%</text>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="canvas-legend" aria-hidden="true">
        <span><i className="legend-dot ok" />healthy</span>
        <span><i className="legend-dot degraded" />degraded</span>
        <span><i className="legend-dot down" />down</span>
        <span className="legend-line sync" />sync
        <span className="legend-line async" />async
        <span>C5 = criticality 5/5</span>
      </div>

      <div className="canvas-zoom" role="group" aria-label="Canvas zoom controls">
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomCenter(1 / 1.25)}>−</button>
        <span className="zoom-pct" aria-live="polite">{Math.round(view.k * 100)}%</span>
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomCenter(1.25)}>+</button>
        <button type="button" className="zoom-fit" aria-label="Fit topology to canvas" title="Fit to canvas (double-click empty canvas)"
          onClick={() => setView(FIT)}>Fit</button>
      </div>
    </div>
  );
}
