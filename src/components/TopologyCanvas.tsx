'use client';

import { useRef } from 'react';
import type { NodeKind, NodeState, Topology } from '@/lib/types';
import { headroom } from '@/lib/simulation';

export const VIEW_W = 1100;
export const VIEW_H = 640;
const NODE_W = 158;
const NODE_H = 66;

function KindGlyph({ kind, x, y, color }: { kind: NodeKind; x: number; y: number; color: string }) {
  const s = { fill: 'none', stroke: color, strokeWidth: 1.8 } as const;
  switch (kind) {
    case 'client': return <g transform={`translate(${x},${y})`}><circle r="7" {...s} /><circle r="2.4" fill={color} /></g>;
    case 'gateway': return <path d={`M ${x} ${y - 9} L ${x + 9} ${y} L ${x} ${y + 9} L ${x - 9} ${y} Z`} {...s} />;
    case 'database': return (
      <g transform={`translate(${x},${y})`}>
        <ellipse cx="0" cy="-6" rx="8" ry="3.4" {...s} />
        <path d="M -8 -6 V 6 A 8 3.4 0 0 0 8 6 V -6" {...s} />
      </g>);
    case 'cache': return (
      <g transform={`translate(${x},${y})`}>
        <path d="M 2 -10 L -6 1 H 0 L -2 10 L 7 -2 H 1 Z" fill={color} />
      </g>);
    case 'queue': return (
      <g transform={`translate(${x},${y})`} stroke={color} strokeWidth="2.2" strokeLinecap="round">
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
  connectFrom: string | null;
  states: Map<string, NodeState>;
  onSelect: (id: string | null) => void;
  onActivate: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
}

export default function TopologyCanvas({ topology, selectedId, connectFrom, states, onSelect, onActivate, onMove }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean } | null>(null);
  const byId = new Map(topology.nodes.map((n) => [n.id, n]));

  function toSvg(clientX: number, clientY: number) {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * VIEW_W,
      y: ((clientY - rect.top) / rect.height) * VIEW_H,
    };
  }

  return (
    <svg ref={svgRef} className="topo-svg" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="application"
      aria-label="Topology editor canvas. Select a component to edit it, drag to rearrange."
      onPointerDown={(e) => { if (e.target === svgRef.current) onSelect(null); }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const p = toSvg(e.clientX, e.clientY);
        drag.current.moved = true;
        onMove(drag.current.id,
          Math.round(Math.min(VIEW_W - 84, Math.max(84, p.x - drag.current.dx))),
          Math.round(Math.min(VIEW_H - 40, Math.max(40, p.y - drag.current.dy))));
      }}
      onPointerUp={() => {
        if (drag.current && !drag.current.moved) onActivate(drag.current.id);
        drag.current = null;
      }}>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#8a8474" />
        </marker>
        <marker id="arrow-hurt" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#e8490f" />
        </marker>
      </defs>

      {topology.edges.map((edge) => {
        const a = byId.get(edge.source); const b = byId.get(edge.target);
        if (!a || !b) return null;
        const x1 = a.x + NODE_W / 2; const y1 = a.y;
        const x2 = b.x - NODE_W / 2 - 6; const y2 = b.y;
        const bend = Math.max(40, Math.abs(x2 - x1) / 2.4);
        const hurt = states.get(edge.target) === 'down' && states.get(edge.source) !== 'healthy';
        return (
          <g key={edge.id}>
            <path className={`edge-line ${edge.sync ? 'sync' : ''} ${hurt ? 'hurt' : ''}`}
              d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`}
              markerEnd={`url(#${hurt ? 'arrow-hurt' : 'arrow'})`}
              opacity={edge.sync ? 1 : 0.55} />
            {!edge.sync && (
              <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 7} textAnchor="middle"
                fontSize="9" letterSpacing="2" fill="#a49c8a" fontFamily="var(--mono)">ASYNC</text>
            )}
          </g>
        );
      })}

      {topology.nodes.map((node) => {
        const state = states.get(node.id) ?? 'healthy';
        const selected = node.id === selectedId;
        const connecting = node.id === connectFrom;
        const spare = headroom(node);
        const fill = state === 'down' ? '#3d1a0b' : state === 'degraded' ? '#3a2f14' : '#1d1b15';
        const stroke = connecting ? '#c99327' : selected ? '#f3efe6'
          : state === 'down' ? '#e8490f' : state === 'degraded' ? '#c99327' : '#4a4638';
        const glyph = state === 'down' ? '#ff8a6b' : state === 'degraded' ? '#e3b959' : '#c9c2ae';
        return (
          <g key={node.id} className="topo-node" transform={`translate(${node.x - NODE_W / 2}, ${node.y - NODE_H / 2})`}
            tabIndex={0} role="button"
            aria-label={`${node.label}, ${node.kind}, ${node.replicas} replicas, state ${state}. Press Enter to select.`}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate(node.id); } }}
            onPointerDown={(e) => {
              e.stopPropagation();
              const p = toSvg(e.clientX, e.clientY);
              drag.current = { id: node.id, dx: p.x - node.x, dy: p.y - node.y, moved: false };
              onSelect(node.id);
            }}>
            {state !== 'healthy' && (
              <rect x="-7" y="-7" width={NODE_W + 14} height={NODE_H + 14} rx="16" fill="none"
                stroke={state === 'down' ? '#e8490f' : '#c99327'} strokeWidth="1.4" opacity="0.65">
                <animate attributeName="opacity" values="0.75;0.15;0.75" dur="1.8s" repeatCount="indefinite" />
              </rect>
            )}
            <rect className="body" width={NODE_W} height={NODE_H} rx="11" fill={fill}
              stroke={stroke} strokeWidth={selected || connecting ? 2.4 : 1.5} />
            <KindGlyph kind={node.kind} x={24} y={26} color={glyph} />
            <text className="node-kind" x={42} y={22}>{node.kind}{connecting ? ' · LINK FROM' : ''}</text>
            <text className="node-label" x={42} y={42}>
              {node.label.length > 15 ? `${node.label.slice(0, 14)}…` : node.label}
            </text>
            <text className="node-meta" x={14} y={59}>
              ×{node.replicas} · {node.load}/{node.capacity * node.replicas} rps
            </text>
            {/* headroom bar */}
            <rect x={104} y={52} width="40" height="5" rx="2.5" fill="#3a362c" />
            <rect x={104} y={52} width={Math.max(2, 40 * Math.max(0, Math.min(1, spare)))} height="5" rx="2.5"
              fill={spare < 0.2 ? '#e8490f' : spare < 0.45 ? '#c99327' : '#5d9470'} />
            {/* criticality pips */}
            {Array.from({ length: 5 }).map((_, i) => (
              <circle key={i} cx={NODE_W - 14 - i * 11} cy={15} r="3"
                fill={i < node.criticality ? '#e8490f' : '#3a362c'} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
