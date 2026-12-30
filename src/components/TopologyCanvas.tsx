'use client';

import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from 'react';
import type { NodeKind, NodeState, Topology } from '@/lib/types';
import { headroom } from '@/lib/simulation';

export const VIEW_W = 1100;
export const VIEW_H = 640;
const NODE_W = 204;
const NODE_H = 80;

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
  /** Changes when a different project opens: refit the view to its content. */
  fitKey: string;
  /** Increment to request a fit-to-content, e.g. after auto-layout. */
  fitSignal: number;
  showMinimap: boolean;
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

export interface TopologyCanvasHandle {
  fit: () => void;
  exportDiagram: (format: 'png' | 'svg', filenameBase: string) => Promise<void>;
}

interface View { k: number; x: number; y: number }
const FIT: View = { k: 1, x: 0, y: 0 };
const FIT_MIN = 0.4;
const FIT_MAX = 1.75;

const MINIMAP_W = 180;
const MINIMAP_H = 110;

function Minimap({ topology, states, selectedId, view, size, onPanTo }: {
  topology: Topology;
  states: Map<string, NodeState>;
  selectedId: string | null;
  view: View;
  size: { w: number; h: number };
  onPanTo: (worldX: number, worldY: number) => void;
}) {
  const pad = 8;
  // Frame the union of the diagram and the visible viewport, so the
  // viewport rectangle stays truthful even when panned away from the nodes.
  let minX = 0; let minY = 0; let maxX = VIEW_W; let maxY = VIEW_H;
  if (topology.nodes.length > 0) {
    minX = Math.min(...topology.nodes.map((n) => n.x)) - NODE_W / 2;
    maxX = Math.max(...topology.nodes.map((n) => n.x)) + NODE_W / 2;
    minY = Math.min(...topology.nodes.map((n) => n.y)) - NODE_H / 2;
    maxY = Math.max(...topology.nodes.map((n) => n.y)) + NODE_H / 2;
  }
  const viewRect = size.w > 0 && size.h > 0 ? {
    x: -view.x / view.k,
    y: -view.y / view.k,
    w: size.w / view.k,
    h: size.h / view.k,
  } : null;
  if (viewRect) {
    minX = Math.min(minX, viewRect.x); minY = Math.min(minY, viewRect.y);
    maxX = Math.max(maxX, viewRect.x + viewRect.w);
    maxY = Math.max(maxY, viewRect.y + viewRect.h);
  }
  const scale = Math.min(
    (MINIMAP_W - pad * 2) / Math.max(1, maxX - minX),
    (MINIMAP_H - pad * 2) / Math.max(1, maxY - minY),
  );
  const offsetX = pad + ((MINIMAP_W - pad * 2) - (maxX - minX) * scale) / 2;
  const offsetY = pad + ((MINIMAP_H - pad * 2) - (maxY - minY) * scale) / 2;
  const mapX = (wx: number) => offsetX + (wx - minX) * scale;
  const mapY = (wy: number) => offsetY + (wy - minY) * scale;

  function panFromPointer(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (MINIMAP_W / rect.width);
    const py = (e.clientY - rect.top) * (MINIMAP_H / rect.height);
    onPanTo(minX + (px - offsetX) / scale, minY + (py - offsetY) / scale);
  }

  const stateFill = (id: string) => {
    const state = states.get(id) ?? 'healthy';
    return state === 'down' ? 'var(--signal)' : state === 'degraded' ? 'var(--ochre)' : 'var(--ws-ok)';
  };

  return (
    <div className="canvas-minimap">
      <svg width={MINIMAP_W} height={MINIMAP_H} viewBox={`0 0 ${MINIMAP_W} ${MINIMAP_H}`}
        role="application" tabIndex={0}
        aria-label="Minimap. Click or drag to pan the canvas. Arrow keys pan too."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          panFromPointer(e);
        }}
        onPointerMove={(e) => { if (e.buttons & 1) panFromPointer(e); }}
        onKeyDown={(e) => {
          if (!viewRect) return;
          const step = 120;
          const cx = viewRect.x + viewRect.w / 2;
          const cy = viewRect.y + viewRect.h / 2;
          if (e.key === 'ArrowLeft') { e.preventDefault(); onPanTo(cx - step, cy); }
          else if (e.key === 'ArrowRight') { e.preventDefault(); onPanTo(cx + step, cy); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); onPanTo(cx, cy - step); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); onPanTo(cx, cy + step); }
        }}>
        {topology.edges.map((edge) => {
          const a = topology.nodes.find((n) => n.id === edge.source);
          const b = topology.nodes.find((n) => n.id === edge.target);
          if (!a || !b) return null;
          return (
            <line key={edge.id} x1={mapX(a.x)} y1={mapY(a.y)} x2={mapX(b.x)} y2={mapY(b.y)}
              style={{ stroke: 'var(--ws-edge)' }} strokeWidth="1" opacity="0.7" />
          );
        })}
        {topology.nodes.map((node) => (
          <rect key={node.id}
            x={mapX(node.x - NODE_W / 2)} y={mapY(node.y - NODE_H / 2)}
            width={Math.max(5, NODE_W * scale)} height={Math.max(4, NODE_H * scale)}
            rx="2"
            style={{ fill: stateFill(node.id) }}
            stroke={node.id === selectedId ? 'var(--ws-text)' : 'none'}
            strokeWidth={node.id === selectedId ? 1.6 : 0}
            opacity="0.92" />
        ))}
        {viewRect && (
          <rect x={mapX(viewRect.x)} y={mapY(viewRect.y)}
            width={Math.max(6, viewRect.w * scale)} height={Math.max(6, viewRect.h * scale)}
            fill="var(--signal)" fillOpacity="0.08"
            style={{ stroke: 'var(--signal)' }} strokeWidth="1.4" />
        )}
      </svg>
    </div>
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const TopologyCanvas = forwardRef<TopologyCanvasHandle, Props>(function TopologyCanvas({
  topology, fitKey, fitSignal, showMinimap, selectedId, selectedEdgeId, connectFrom, snap, states,
  onSelect, onSelectEdge, onActivate, onMove, onDragStart,
}, ref) {
  const svgRef = useRef<SVGSVGElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [view, setView] = useState<View>(FIT);
  // True while the view is the automatic fit: canvas resizes (rails, focus
  // mode, dock) then refit so the diagram grows with the space. Any manual
  // zoom or pan turns it off until Fit is pressed again.
  const fittedRef = useRef(true);
  const nodesRef = useRef(topology.nodes);
  nodesRef.current = topology.nodes;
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

  /**
   * The SVG viewBox matches the stage pixel size, so view.k is the true
   * on-screen scale (pixels per world unit) and the readout is honest.
   * World point p renders at view.x + k * p.x pixels from the stage edge.
   */
  function toWorld(clientX: number, clientY: number) {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: (clientX - rect.left - view.x) / view.k,
      y: (clientY - rect.top - view.y) / view.k,
    };
  }

  /** Frame the node bounding box inside the stage, capped so small
      topologies stay sane and floored so huge ones stay legible. */
  const fitToContent = useCallback(() => {
    const { w, h } = size;
    if (w < 40 || h < 40) return;
    const nodes = nodesRef.current;
    let minX = 0; let minY = 0; let maxX = VIEW_W; let maxY = VIEW_H;
    if (nodes.length > 0) {
      minX = Math.min(...nodes.map((n) => n.x)) - NODE_W / 2;
      maxX = Math.max(...nodes.map((n) => n.x)) + NODE_W / 2;
      minY = Math.min(...nodes.map((n) => n.y)) - NODE_H / 2;
      maxY = Math.max(...nodes.map((n) => n.y)) + NODE_H / 2;
    }
    // About 36px of breathing room on a large canvas, less on a small one
    // so the padding never shrinks the diagram below the old letterbox fit.
    const padX = Math.min(36, Math.max(14, w * 0.03));
    const padY = Math.min(36, Math.max(14, h * 0.045));
    const k = Math.min(FIT_MAX, Math.max(FIT_MIN,
      Math.min((w - padX * 2) / Math.max(1, maxX - minX), (h - padY * 2) / Math.max(1, maxY - minY))));
    fittedRef.current = true;
    setView({
      k,
      x: (w - k * (minX + maxX)) / 2,
      y: (h - k * (minY + maxY)) / 2,
    });
  }, [size]);

  // Measure the stage; refit on resize only while in automatic-fit mode.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setSize((prev) => (Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1
        ? prev : { w: r.width, h: r.height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fit on first measure, on project switch, and on resize while fitted.
  const lastFitKey = useRef<string | null>(null);
  useEffect(() => {
    if (size.w < 40) return;
    if (lastFitKey.current !== fitKey) {
      lastFitKey.current = fitKey;
      fittedRef.current = true;
      fitToContent();
    } else if (fittedRef.current) {
      fitToContent();
    }
  }, [size, fitKey, fitToContent]);

  // External fit requests (auto-layout) arrive as an incrementing signal.
  // The ref keeps the effect from refiring on every canvas resize.
  const fitRef = useRef(fitToContent);
  fitRef.current = fitToContent;
  const lastFitSignal = useRef(0);
  useEffect(() => {
    if (fitSignal > 0 && fitSignal !== lastFitSignal.current) {
      lastFitSignal.current = fitSignal;
      fitRef.current();
    }
  }, [fitSignal]);

  /**
   * Serialize the diagram as a standalone SVG: content bounding box as the
   * viewBox, theme canvas color as background, and every CSS variable or
   * class-driven paint resolved to a computed inline value so the file
   * renders correctly outside the app.
   */
  const buildExportSvg = useCallback((): { text: string; width: number; height: number } => {
    const svg = svgRef.current;
    if (!svg) throw new Error('Canvas is not ready yet.');
    const nodes = nodesRef.current;
    const pad = 48;
    let minX = 0; let minY = 0; let maxX = VIEW_W; let maxY = VIEW_H;
    if (nodes.length > 0) {
      minX = Math.min(...nodes.map((n) => n.x)) - NODE_W / 2 - pad;
      maxX = Math.max(...nodes.map((n) => n.x)) + NODE_W / 2 + pad;
      minY = Math.min(...nodes.map((n) => n.y)) - NODE_H / 2 - pad;
      maxY = Math.max(...nodes.map((n) => n.y)) + NODE_H / 2 + pad;
    }
    const width = Math.round(maxX - minX);
    const height = Math.round(maxY - minY);
    const background = getComputedStyle(document.documentElement)
      .getPropertyValue('--ws-canvas').trim() || '#111114';

    const clone = svg.cloneNode(true) as SVGSVGElement;
    const originals = [svg, ...svg.querySelectorAll('*')];
    const clones = [clone, ...clone.querySelectorAll('*')];
    const paintProps = [
      'fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width',
      'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity',
      'font-size', 'font-weight', 'letter-spacing', 'text-anchor',
    ];
    originals.forEach((original, i) => {
      const copy = clones[i] as Element;
      if (!copy) return;
      const computed = getComputedStyle(original as Element);
      const declarations: string[] = [];
      for (const prop of paintProps) {
        const value = computed.getPropertyValue(prop);
        if (value) declarations.push(`${prop}:${value}`);
      }
      const family = computed.getPropertyValue('font-family');
      if (family) {
        const fallback = /mono|consolas|courier/i.test(family) ? 'monospace' : 'sans-serif';
        declarations.push(`font-family:${family}, ${fallback}`);
      }
      if (computed.textTransform === 'uppercase' && copy.children.length === 0 && copy.textContent) {
        copy.textContent = copy.textContent.toUpperCase();
      }
      copy.setAttribute('style', declarations.join(';'));
      if ((original as Element).matches('.canvas-bg, .survey-frame, .edge-hit, animate')) {
        copy.setAttribute('data-export-remove', '1');
      }
      copy.removeAttribute('class');
      copy.removeAttribute('tabindex');
      copy.removeAttribute('role');
      copy.removeAttribute('aria-label');
      copy.removeAttribute('aria-hidden');
    });

    // Editor-only layers never belong in an exported diagram.
    clone.querySelectorAll('[data-export-remove]').forEach((el) => el.remove());
    // Classes were stripped above, so find the world group by its transform.
    const world = [...clone.querySelectorAll(':scope > g')]
      .find((g) => g.getAttribute('transform'));
    world?.removeAttribute('transform');

    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('x', String(minX));
    bg.setAttribute('y', String(minY));
    bg.setAttribute('width', String(width));
    bg.setAttribute('height', String(height));
    bg.setAttribute('fill', background);
    if (world) clone.insertBefore(bg, world);
    else clone.appendChild(bg);

    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    clone.setAttribute('viewBox', `${minX} ${minY} ${width} ${height}`);
    clone.removeAttribute('preserveAspectRatio');
    clone.setAttribute('style', `background:${background}`);
    return { text: new XMLSerializer().serializeToString(clone), width, height };
  }, []);

  const exportDiagram = useCallback(async (format: 'png' | 'svg', filenameBase: string) => {
    const { text, width, height } = buildExportSvg();
    const svgBlob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
    if (format === 'svg') {
      downloadBlob(svgBlob, `${filenameBase}-topology.svg`);
      return;
    }
    const url = URL.createObjectURL(svgBlob);
    try {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('Could not rasterize the diagram.'));
        image.src = url;
      });
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas export is unavailable in this browser.');
      const background = getComputedStyle(document.documentElement)
        .getPropertyValue('--ws-canvas').trim() || '#111114';
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!png) throw new Error('Could not create the PNG file.');
      downloadBlob(png, `${filenameBase}-topology.png`);
    } finally {
      URL.revokeObjectURL(url);
    }
  }, [buildExportSvg]);

  useImperativeHandle(ref, () => ({
    fit: () => fitRef.current(),
    exportDiagram,
  }), [exportDiagram]);

  function zoomAt(clientX: number, clientY: number, factor: number) {
    const rect = svgRef.current!.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    fittedRef.current = false;
    setView((v) => {
      const k = Math.min(2.5, Math.max(0.35, v.k * factor));
      const wx = (px - v.x) / v.k;
      const wy = (py - v.y) / v.k;
      return { k, x: px - wx * k, y: py - wy * k };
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
    <div className="canvas-stage" ref={stageRef}>
      <svg ref={svgRef} className={`topo-svg ${pan.current ? 'panning' : ''}`}
        viewBox={`0 0 ${Math.max(1, size.w)} ${Math.max(1, size.h)}`} preserveAspectRatio="none"
        role="application"
        aria-label="Topology editor canvas. Select a component to edit it, drag to rearrange, scroll to zoom, drag empty space to pan."
        onPointerMove={(e) => {
          if (pan.current) {
            const dx = e.clientX - pan.current.sx;
            const dy = e.clientY - pan.current.sy;
            if (Math.abs(dx) + Math.abs(dy) > 4) pan.current.moved = true;
            if (pan.current.moved) fittedRef.current = false;
            setView((v) => ({ ...v, x: pan.current!.vx + dx, y: pan.current!.vy + dy }));
            return;
          }
          if (!drag.current) return;
          if (Math.abs(e.clientX - drag.current.sx) + Math.abs(e.clientY - drag.current.sy) > 4) {
            if (!drag.current.moved) onDragStart();
            drag.current.moved = true;
          }
          if (!drag.current.moved) return;
          const p = toWorld(e.clientX, e.clientY);
          let x = Math.min(VIEW_W - NODE_W / 2, Math.max(NODE_W / 2, p.x - drag.current.dx));
          let y = Math.min(VIEW_H - NODE_H / 2, Math.max(NODE_H / 2, p.y - drag.current.dy));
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
          if ((e.target as Element).classList?.contains('canvas-bg')) fitToContent();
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

        <rect className="canvas-bg" x={-2000} y={-2000} width={VIEW_W + 4000} height={VIEW_H + 4000}
          fill="transparent"
          onPointerDown={(e) => {
            pan.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
          }} />

        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {/* survey frame: corner coordinates and edge ticks */}
          <g className="survey-frame" aria-hidden="true">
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
              <g key={edge.id} className="topo-edge" opacity={dimmed ? 0.28 : 1}>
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
            const label = node.label.length > 21 ? `${node.label.slice(0, 20)}…` : node.label;
            const dimmed = neighbors !== null && !neighbors.has(node.id);
            return (
              <g key={node.id} className="topo-node" transform={`translate(${node.x - NODE_W / 2}, ${node.y - NODE_H / 2})`}
                opacity={dimmed ? 0.45 : 1}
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
                <KindGlyph kind={node.kind} x={24} y={20} color={glyph} />
                <text className="node-kind" x={40} y={24}>{node.kind}{connecting ? ' · LINK FROM' : ''}</text>
                <text className="node-crit" x={NODE_W - 12} y={24} textAnchor="end">C{node.criticality}</text>
                <text className="node-label" x={14} y={51}>{label}</text>
                <text className="node-meta" x={14} y={71}>
                  ×{node.replicas} · {node.load}/{node.capacity * node.replicas}
                </text>
                <rect x={132} y={65} width="34" height="4" style={{ fill: 'var(--ws-bg)' }} />
                <rect x={132} y={65} width={Math.max(2, 34 * Math.max(0, Math.min(1, spare)))} height="4"
                  style={{ fill: spare < 0.2 ? 'var(--signal)' : spare < 0.45 ? 'var(--ochre)' : 'var(--ws-ok)' }} />
                <text className="node-meta" x={170} y={71}>{sparePct}%</text>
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

      {showMinimap && (
        <Minimap topology={topology} states={states} selectedId={selectedId}
          view={view} size={size}
          onPanTo={(worldX, worldY) => {
            fittedRef.current = false;
            setView((v) => ({ ...v, x: size.w / 2 - v.k * worldX, y: size.h / 2 - v.k * worldY }));
          }} />
      )}

      <div className="canvas-zoom" role="group" aria-label="Canvas zoom controls">
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomCenter(1 / 1.25)}>−</button>
        <span className="zoom-pct" aria-live="polite">{Math.round(view.k * 100)}%</span>
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomCenter(1.25)}>+</button>
        <button type="button" className="zoom-fit" aria-label="Fit topology to canvas" title="Fit diagram to canvas (double-click empty canvas)"
          onClick={fitToContent}>Fit</button>
      </div>
    </div>
  );
});

export default TopologyCanvas;
