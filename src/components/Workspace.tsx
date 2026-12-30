'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import TopologyCanvas, { type TopologyCanvasHandle } from './TopologyCanvas';
import { autoLayoutPositions, fuzzyScore, slugify } from '@/lib/workspaceTools';
import { Wordmark } from './Logo';
import ThemeToggle from './ThemeToggle';
import { TEMPLATES } from '@/lib/templates';
import { KIND_META, type NodeKind, type NodeState, type Project, type Recommendation, type SavedRun, type SimulationResult, type Topology } from '@/lib/types';

interface User { id: string; name: string; email: string }
type Tab = 'simulate' | 'inspect' | 'history';

const inr = (v: number) => '₹' + v.toLocaleString('en-IN');
const uid = () => Math.random().toString(36).slice(2, 10);

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Request failed.');
  return data as T;
}

interface TopoWarning { id: string; text: string; nodeId?: string }

function topologyWarnings(topology: Topology): TopoWarning[] {
  const warnings: TopoWarning[] = [];
  const degree = new Map<string, number>();
  for (const e of topology.edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  if (topology.nodes.length > 1) {
    for (const n of topology.nodes) {
      if (!degree.get(n.id)) warnings.push({ id: `orphan-${n.id}`, text: `${n.label} is not connected to anything`, nodeId: n.id });
    }
  }
  if (topology.nodes.length > 0 && !topology.nodes.some((n) => n.kind === 'client')) {
    warnings.push({ id: 'no-client', text: 'No client or entry point in this topology' });
  }
  for (const n of topology.nodes) {
    if (n.replicas === 1 && n.criticality >= 4 && n.kind !== 'client' && n.kind !== 'external') {
      warnings.push({ id: `single-${n.id}`, text: `${n.label} is C${n.criticality} on a single replica`, nodeId: n.id });
    }
  }
  // Directed cycle check (iterative DFS with colors).
  const adj = new Map<string, string[]>();
  for (const e of topology.edges) adj.set(e.source, [...(adj.get(e.source) ?? []), e.target]);
  const color = new Map<string, number>();
  let cycleNode: string | undefined;
  const visit = (id: string): boolean => {
    color.set(id, 1);
    for (const next of adj.get(id) ?? []) {
      if (color.get(next) === 1) { cycleNode = next; return true; }
      if (!color.get(next) && visit(next)) return true;
    }
    color.set(id, 2);
    return false;
  };
  for (const n of topology.nodes) {
    if (!color.get(n.id) && visit(n.id)) break;
  }
  if (cycleNode) {
    const label = topology.nodes.find((n) => n.id === cycleNode)?.label ?? cycleNode;
    warnings.push({ id: 'cycle', text: `Dependency cycle through ${label}`, nodeId: cycleNode });
  }
  return warnings;
}

const KIND_ORDER: NodeKind[] = ['client', 'gateway', 'service', 'database', 'cache', 'queue', 'external'];

function OriginGlyph({ kind }: { kind: NodeKind }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7 } as const;
  return (
    <svg className="origin-glyph" viewBox="-12 -12 24 24" width="18" height="18" aria-hidden="true">
      {kind === 'client' && (<><circle r="7" {...common} /><circle r="2.4" fill="currentColor" /></>)}
      {kind === 'gateway' && <path d="M 0 -9 L 9 0 L 0 9 L -9 0 Z" {...common} />}
      {kind === 'database' && (<><ellipse cx="0" cy="-6" rx="8" ry="3.4" {...common} /><path d="M -8 -6 V 6 A 8 3.4 0 0 0 8 6 V -6" {...common} /></>)}
      {kind === 'cache' && <path d="M 2 -10 L -6 1 H 0 L -2 10 L 7 -2 H 1 Z" fill="currentColor" />}
      {kind === 'queue' && (<g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="-8" y1="-6" x2="8" y2="-6" /><line x1="-8" y1="0" x2="4" y2="0" /><line x1="-8" y1="6" x2="8" y2="6" /></g>)}
      {kind === 'external' && <path d="M -8 -5 L 0 -10 L 8 -5 L 8 5 L 0 10 L -8 5 Z" {...common} />}
      {kind === 'service' && <rect x="-8" y="-8" width="16" height="16" rx="3" {...common} />}
    </svg>
  );
}

function SectionHead({ index, title, aside }: { index: string; title: string; aside?: string }) {
  return (
    <div className="sim-section-head">
      <span className="sim-section-index">{index}</span>
      <span className="sim-section-title">{title}</span>
      <span className="sim-section-rule" aria-hidden="true" />
      {aside && <span className="sim-section-aside">{aside}</span>}
    </div>
  );
}

export default function Workspace({ user }: { user: User }) {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [snap, setSnap] = useState(true);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayPulse, setReplayPulse] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [fitSignal, setFitSignal] = useState(0);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [originSearch, setOriginSearch] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [past, setPast] = useState<Topology[]>([]);
  const [future, setFuture] = useState<Topology[]>([]);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('simulate');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(true);

  const [originId, setOriginId] = useState('');
  const [intensity, setIntensity] = useState(100);
  const [runsCount, setRunsCount] = useState(500);
  const [duration, setDuration] = useState(60);
  const [cost, setCost] = useState(2500);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [history, setHistory] = useState<SavedRun[]>([]);
  const [running, setRunning] = useState(false);
  const [wave, setWave] = useState(0);
  const [playing, setPlaying] = useState(false);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const coalesce = useRef<{ key: string; time: number }>({ key: '', time: 0 });
  const canvasRef = useRef<TopologyCanvasHandle>(null);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const paletteListRef = useRef<HTMLDivElement>(null);
  const originListRef = useRef<HTMLDivElement>(null);

  const active = projects.find((p) => p.id === activeId) ?? null;
  const selected = active?.topology.nodes.find((n) => n.id === selectedId) ?? null;
  const selectedEdge = active?.topology.edges.find((e) => e.id === selectedEdgeId) ?? null;
  const warnings = useMemo(() => (active ? topologyWarnings(active.topology) : []), [active]);
  const originNodes = useMemo(() => {
    if (!active) return [];
    const q = originSearch.trim().toLowerCase();
    return [...active.topology.nodes]
      .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
        || b.criticality - a.criticality || a.label.localeCompare(b.label))
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.kind.includes(q));
  }, [active, originSearch]);
  const severityWord = intensity >= 100 ? 'total failure'
    : intensity >= 75 ? 'severe failure'
    : intensity >= 50 ? 'major failure'
    : intensity >= 25 ? 'partial failure' : 'minor degradation';

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3600);
  }, []);

  // Rail collapse persists across visits. The replay overlay always starts
  // closed so the diagram keeps the full canvas height.
  useEffect(() => {
    try {
      setLeftCollapsed(window.localStorage.getItem('faultline-left-collapsed') === '1');
      setRightCollapsed(window.localStorage.getItem('faultline-right-collapsed') === '1');
      setShowMinimap(window.localStorage.getItem('faultline-minimap') !== '0');
    } catch { /* storage unavailable: defaults stand */ }
  }, []);

  const toggleLeft = useCallback(() => {
    setLeftCollapsed((v) => {
      try { window.localStorage.setItem('faultline-left-collapsed', v ? '0' : '1'); } catch { /* ignore */ }
      return !v;
    });
  }, []);
  const toggleRight = useCallback(() => {
    setRightCollapsed((v) => {
      try { window.localStorage.setItem('faultline-right-collapsed', v ? '0' : '1'); } catch { /* ignore */ }
      return !v;
    });
  }, []);
  const toggleReplay = useCallback(() => setReplayOpen((v) => !v), []);
  const toggleMinimap = useCallback(() => {
    setShowMinimap((v) => {
      try { window.localStorage.setItem('faultline-minimap', v ? '0' : '1'); } catch { /* ignore */ }
      return !v;
    });
  }, []);

  const loadHistory = useCallback(async (project: Project) => {
    try {
      const data = await api<{ runs: SavedRun[] }>(`/api/projects/${project.id}/runs`);
      setHistory(data.runs);
      const latest = data.runs[0];
      if (latest && project.topology.nodes.some((n) => n.id === latest.result.input.originId)) {
        // Controls must agree with the restored result, not the default origin.
        setOriginId(latest.result.input.originId);
        setIntensity(Math.round(latest.result.input.intensity * 100));
        setRunsCount(latest.result.input.runs);
        setDuration(latest.result.input.durationMinutes);
        setCost(latest.result.input.costPerMinute);
        setResult(latest.result); setWave(latest.result.maxWave);
      } else setResult(null);
    } catch { setHistory([]); }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const data = await api<{ projects: Project[] }>('/api/projects');
        setProjects(data.projects);
        if (data.projects[0]) {
          setActiveId(data.projects[0].id);
          setOriginId(data.projects[0].topology.nodes.find((n) => n.kind === 'database')?.id
            ?? data.projects[0].topology.nodes[0]?.id ?? '');
          await loadHistory(data.projects[0]);
        }
      } catch (e) { showToast(e instanceof Error ? e.message : 'Could not load projects.'); }
      finally { setLoading(false); }
    })();
  }, [loadHistory, showToast]);

  useEffect(() => {
    if (!playing || !result) return;
    const id = setInterval(() => {
      setWave((w) => {
        if (w >= result.maxWave) { setPlaying(false); return w; }
        return w + 1;
      });
    }, 950);
    return () => clearInterval(id);
  }, [playing, result]);

  const states = useMemo(() => {
    const map = new Map<string, NodeState>();
    if (active) for (const n of active.topology.nodes) map.set(n.id, 'healthy');
    if (result) for (const ev of result.timeline) if (ev.wave <= wave) map.set(ev.nodeId, ev.state);
    return map;
  }, [active, result, wave]);

  // Keep the selected origin visible inside its own list on mount, project
  // switch and preset change, without scrolling the panel or page.
  useEffect(() => {
    if (tab !== 'simulate' || !originId || loading) return;
    const frame = requestAnimationFrame(() => {
      const list = originListRef.current;
      const row = list?.querySelector<HTMLElement>(`[data-origin-id="${CSS.escape(originId)}"]`);
      if (!list || !row) return;
      const rowTop = row.offsetTop;
      const rowBottom = rowTop + row.offsetHeight;
      if (rowTop < list.scrollTop) list.scrollTop = rowTop;
      else if (rowBottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = rowBottom - list.clientHeight;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [originId, activeId, tab, loading, originNodes.length]);

  // Drop selections that no longer exist after undo, redo or deletion.
  useEffect(() => {
    if (!active) return;
    if (selectedId && !active.topology.nodes.some((n) => n.id === selectedId)) setSelectedId(null);
    if (selectedEdgeId && !active.topology.edges.some((e) => e.id === selectedEdgeId)) setSelectedEdgeId(null);
  }, [active, selectedId, selectedEdgeId]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = !!target?.closest('input, select, textarea, [contenteditable="true"]');
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteQuery('');
        setPaletteIndex(0);
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        if (typing) return;
        e.preventDefault(); redo(); return;
      }
      if (typing || mod || e.altKey) return;
      if (e.key === 'Escape') {
        if (paletteOpen) setPaletteOpen(false);
        else if (showShortcuts) setShowShortcuts(false);
        else if (replayOpen) setReplayOpen(false);
        else if (focusMode) setFocusMode(false);
        else if (connectFrom) setConnectFrom(null);
        else { setSelectedId(null); setSelectedEdgeId(null); }
      } else if (e.key === '[') {
        toggleLeft();
      } else if (e.key === ']') {
        toggleRight();
      } else if (e.key.toLowerCase() === 'f') {
        setFocusMode((v) => !v);
      } else if (e.key.toLowerCase() === 'a') {
        applyAutoLayout();
      } else if (e.key.toLowerCase() === 'm') {
        toggleMinimap();
      } else if ((e.key === 'Delete' || e.key === 'Backspace')) {
        if (selectedEdge) { e.preventDefault(); deleteSelectedEdge(); }
        else if (selected) { e.preventDefault(); deleteSelected(); }
      } else if (e.key.toLowerCase() === 'l') {
        if (connectFrom) setConnectFrom(null);
        else if (selectedId) setConnectFrom(selectedId);
        else showToast('Select the dependent component first, then press L.');
      } else if (e.key === '?') {
        setShowShortcuts((v) => !v);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (paletteOpen) paletteInputRef.current?.focus();
  }, [paletteOpen]);

  useEffect(() => {
    paletteListRef.current
      ?.querySelector('[data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [paletteIndex, paletteQuery]);

  function applyTopology(next: Topology) {
    if (!active) return;
    const projectId = active.id;
    setProjects((ps) => ps.map((p) => (p.id === projectId ? { ...p, topology: next } : p)));
    setSaveState('dirty');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaveState('saving');
      try {
        await api(`/api/projects/${projectId}`, { method: 'PUT', body: JSON.stringify({ topology: next }) });
        setSaveState('saved');
      } catch (e) {
        setSaveState('dirty');
        showToast(e instanceof Error ? e.message : 'Save failed.');
      }
    }, 650);
  }

  function pushHistory() {
    if (!active) return;
    const snapshot = active.topology;
    setPast((p) => [...p.slice(-49), snapshot]);
    setFuture([]);
  }

  function mutateTopology(next: Topology, opts?: { skipHistory?: boolean; coalesceKey?: string }) {
    if (!active) return;
    if (!opts?.skipHistory) {
      const now = Date.now();
      const coalesced = opts?.coalesceKey && coalesce.current.key === opts.coalesceKey
        && now - coalesce.current.time < 1000;
      if (!coalesced) pushHistory();
      if (opts?.coalesceKey) coalesce.current = { key: opts.coalesceKey, time: now };
    }
    applyTopology(next);
  }

  function undo() {
    if (!active || past.length === 0) return;
    const previous = past[past.length - 1];
    setPast(past.slice(0, -1));
    setFuture((f) => [active.topology, ...f].slice(0, 50));
    applyTopology(previous);
  }

  function redo() {
    if (!active || future.length === 0) return;
    const next = future[0];
    setFuture(future.slice(1));
    setPast((p) => [...p.slice(-49), active.topology]);
    applyTopology(next);
  }

  function applyAutoLayout() {
    if (!active || active.topology.nodes.length === 0) return;
    const positions = autoLayoutPositions(active.topology);
    mutateTopology({
      ...active.topology,
      nodes: active.topology.nodes.map((n) => {
        const p = positions.get(n.id);
        return p ? { ...n, x: p.x, y: p.y } : n;
      }),
    });
    // Fit after the new positions render; one history entry covers the move.
    setFitSignal((v) => v + 1);
    showToast('Layout applied, undo with Ctrl+Z');
  }

  async function exportDiagram(format: 'png' | 'svg') {
    if (!active) return;
    try {
      await canvasRef.current?.exportDiagram(format, slugify(active.name));
      showToast(`Diagram exported as ${format.toUpperCase()}.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Export failed.');
    }
  }

  function toggleLinkMode() {
    if (connectFrom) setConnectFrom(null);
    else if (selectedId) setConnectFrom(selectedId);
    else showToast('Select the dependent component first, then press Link.');
  }

  type ScenarioPreset = {
    id: string;
    label: string;
    sub: string;
    disabledReason?: string;
    apply: () => void;
  };

  function scenarioPresets(): ScenarioPreset[] {
    if (!active) return [];
    const nodes = active.topology.nodes;
    const database = nodes.find((n) => n.kind === 'database');
    const cache = nodes.find((n) => n.kind === 'cache');
    const origin = nodes.find((n) => n.id === originId);
    const azTarget = nodes
      .filter((n) => n.replicas === 1)
      .sort((a, b) => b.criticality - a.criticality || a.label.localeCompare(b.label))[0];
    return [
      {
        id: 'database-outage', label: 'Database outage', sub: database ? database.label : 'no database',
        disabledReason: database ? undefined : 'No database in this topology',
        apply: () => { if (database) { setOriginId(database.id); setIntensity(100); } },
      },
      {
        id: 'cache-loss', label: 'Cache loss', sub: cache ? cache.label : 'no cache',
        disabledReason: cache ? undefined : 'No cache in this topology',
        apply: () => { if (cache) { setOriginId(cache.id); setIntensity(100); } },
      },
      {
        id: 'partial-degradation', label: 'Partial degradation', sub: origin ? origin.label : 'current origin',
        disabledReason: origin ? undefined : 'Choose a failure origin first',
        apply: () => setIntensity(40),
      },
      {
        id: 'traffic-spike', label: 'Traffic spike', sub: '30% · 30 min',
        disabledReason: origin ? undefined : 'Choose a failure origin first',
        apply: () => {
          setIntensity(30);
          setDuration(30);
          showToast('Traffic spike preset: 30% intensity for 30 minutes. Origin and cost unchanged.');
        },
      },
      {
        id: 'az-failure', label: 'AZ failure', sub: azTarget ? azTarget.label : 'single replica',
        disabledReason: azTarget ? undefined : 'No single-replica component to knock out',
        apply: () => { if (azTarget) { setOriginId(azTarget.id); setIntensity(80); } },
      },
    ];
  }

  async function openProject(project: Project) {
    setActiveId(project.id);
    setSelectedId(null); setSelectedEdgeId(null); setConnectFrom(null); setResult(null); setWave(0);
    setReplayOpen(false); setReplayPulse(false); setActivePreset(null); setOriginSearch('');
    setPast([]); setFuture([]);
    setOriginId(project.topology.nodes.find((n) => n.kind === 'database')?.id
      ?? project.topology.nodes[0]?.id ?? '');
    await loadHistory(project);
  }

  async function createFromTemplate(templateId: string) {
    try {
      const data = await api<{ project: Project }>('/api/projects', {
        method: 'POST', body: JSON.stringify({ templateId }),
      });
      setProjects((ps) => [data.project, ...ps]);
      await openProject(data.project);
      showToast(`${data.project.name} surveyed and ready. Break something.`);
    } catch (e) { showToast(e instanceof Error ? e.message : 'Could not create project.'); }
  }

  function addNode(kind: NodeKind) {
    if (!active) return;
    const count = active.topology.nodes.filter((n) => n.kind === kind).length + 1;
    const node = {
      id: uid(), label: `${KIND_META[kind].label} ${count}`, kind,
      x: 260 + (active.topology.nodes.length % 4) * 220,
      y: 140 + (active.topology.nodes.length % 4) * 120,
      replicas: kind === 'database' ? 1 : 2, capacity: 800, load: 400, criticality: 3,
    };
    mutateTopology({ ...active.topology, nodes: [...active.topology.nodes, node] });
    setSelectedId(node.id); setSelectedEdgeId(null); setTab('inspect');
  }

  function activateNode(id: string) {
    if (!active) return;
    if (connectFrom) {
      if (connectFrom === id) { setConnectFrom(null); return; }
      const exists = active.topology.edges.some((e) => e.source === connectFrom && e.target === id);
      if (exists) { showToast('That dependency already exists.'); setConnectFrom(null); return; }
      mutateTopology({
        ...active.topology,
        edges: [...active.topology.edges, { id: uid(), source: connectFrom, target: id, sync: true }],
      });
      const from = active.topology.nodes.find((n) => n.id === connectFrom)?.label;
      const to = active.topology.nodes.find((n) => n.id === id)?.label;
      showToast(`${from} now depends on ${to}. Toggle async in Inspect if a queue sits between them.`);
      setConnectFrom(null);
      return;
    }
    setSelectedId(id); setSelectedEdgeId(null);
  }

  function patchNode(patch: Partial<Topology['nodes'][number]>) {
    if (!active || !selected) return;
    mutateTopology({
      ...active.topology,
      nodes: active.topology.nodes.map((n) => (n.id === selected.id ? { ...n, ...patch } : n)),
    }, { coalesceKey: `node-${selected.id}-${Object.keys(patch).join(',')}` });
  }

  function duplicateSelected() {
    if (!active || !selected) return;
    const copy = {
      ...selected, id: uid(), label: `${selected.label} copy`.slice(0, 60),
      x: Math.min(998, selected.x + 40), y: Math.min(600, selected.y + 40),
    };
    mutateTopology({ ...active.topology, nodes: [...active.topology.nodes, copy] });
    setSelectedId(copy.id); setSelectedEdgeId(null);
    showToast(`${copy.label} added. Link it into the topology to make it count.`);
  }

  function deleteSelectedEdge() {
    if (!active || !selectedEdge) return;
    const from = active.topology.nodes.find((n) => n.id === selectedEdge.source)?.label;
    const to = active.topology.nodes.find((n) => n.id === selectedEdge.target)?.label;
    mutateTopology({ ...active.topology, edges: active.topology.edges.filter((e) => e.id !== selectedEdge.id) });
    setSelectedEdgeId(null);
    showToast(`Dependency removed: ${from} no longer depends on ${to}.`);
  }

  /** Map a recommendation to a concrete topology edit, when one is safe. */
  function applyFix(rec: Recommendation): { label: string; run: () => void } | null {
    if (!active) return null;
    const topo = active.topology;
    const dash = rec.id.indexOf('-');
    const kind = rec.id.slice(0, dash);
    const rest = rec.id.slice(dash + 1);
    const node = topo.nodes.find((n) => n.id === (rec.nodeId ?? rest));
    const rerun = 'Re-run the cascade to measure the gain.';
    if ((kind === 'replica' || kind === 'spof') && node && node.replicas === 1) {
      return {
        label: 'Apply: add replica',
        run: () => {
          mutateTopology({ ...topo, nodes: topo.nodes.map((n) => (n.id === node.id ? { ...n, replicas: n.replicas + 1 } : n)) });
          showToast(`${node.label} now runs ${node.replicas + 1} replicas. ${rerun}`);
        },
      };
    }
    if (kind === 'headroom' && node) {
      const needed = Math.ceil(node.load / 0.6 / node.replicas);
      if (needed <= node.capacity) return null;
      return {
        label: `Apply: scale capacity to ${needed} rps`,
        run: () => {
          mutateTopology({ ...topo, nodes: topo.nodes.map((n) => (n.id === node.id ? { ...n, capacity: needed } : n)) });
          showToast(`${node.label} capacity scaled to ${needed} rps per replica, about 40% headroom. ${rerun}`);
        },
      };
    }
    if (kind === 'decouple') {
      const edge = topo.edges.find((e) => e.id === rest);
      if (!edge || !edge.sync) return null;
      const from = topo.nodes.find((n) => n.id === edge.source)?.label;
      const to = topo.nodes.find((n) => n.id === edge.target)?.label;
      return {
        label: 'Apply: make async',
        run: () => {
          mutateTopology({ ...topo, edges: topo.edges.map((e) => (e.id === edge.id ? { ...e, sync: false } : e)) });
          showToast(`${from} now calls ${to} asynchronously. ${rerun}`);
        },
      };
    }
    if (kind === 'cache') {
      const edge = topo.edges.find((e) => e.id === rest);
      if (!edge) return null;
      const source = topo.nodes.find((n) => n.id === edge.source);
      const target = topo.nodes.find((n) => n.id === edge.target);
      if (!source || !target) return null;
      return {
        label: 'Apply: insert cache',
        run: () => {
          const cache = {
            id: uid(), label: `${target.label} cache`.slice(0, 60), kind: 'cache' as NodeKind,
            x: Math.round((source.x + target.x) / 2), y: Math.max(60, Math.round((source.y + target.y) / 2) - 90),
            replicas: 2, capacity: 4000, load: Math.round(target.load * 0.6),
            criticality: Math.max(1, target.criticality - 1),
          };
          mutateTopology({
            nodes: [...topo.nodes, cache],
            edges: [
              ...topo.edges.filter((e) => e.id !== edge.id),
              { id: uid(), source: source.id, target: cache.id, sync: true },
              { id: uid(), source: cache.id, target: target.id, sync: true },
            ],
          });
          setSelectedId(cache.id); setSelectedEdgeId(null);
          showToast(`${cache.label} inserted between ${source.label} and ${target.label}. ${rerun}`);
        },
      };
    }
    return null;
  }

  function deleteSelected() {
    if (!active || !selected) return;
    mutateTopology({
      nodes: active.topology.nodes.filter((n) => n.id !== selected.id),
      edges: active.topology.edges.filter((e) => e.source !== selected.id && e.target !== selected.id),
    });
    showToast(`${selected.label} removed from the topology.`);
    setSelectedId(null);
  }

  async function runSimulation() {
    if (!active) return;
    if (!originId) { showToast('Choose where the failure starts.'); return; }
    setRunning(true);
    try {
      // Flush any pending topology save first so the server simulates what you see.
      await api(`/api/projects/${active.id}`, {
        method: 'PUT', body: JSON.stringify({ topology: active.topology }),
      });
      setSaveState('saved');
      const data = await api<{ run: SavedRun }>(`/api/projects/${active.id}/runs`, {
        method: 'POST',
        body: JSON.stringify({
          originId, intensity: intensity / 100, runs: runsCount,
          durationMinutes: duration, costPerMinute: cost, seed: 42,
        }),
      });
      setResult(data.run.result);
      // Fresh runs keep the replay as a slim bar; pulse it once so the
      // engineer notices where the wave controls landed.
      setReplayOpen(false);
      setReplayPulse(true);
      if (pulseTimer.current) clearTimeout(pulseTimer.current);
      pulseTimer.current = setTimeout(() => setReplayPulse(false), 1700);
      setHistory((h) => [data.run, ...h]);
      setWave(0); setPlaying(true);
      showToast(`Cascade complete. Resilience ${data.run.result.resilienceScore}/100. Replay it wave by wave.`);
    } catch (e) { showToast(e instanceof Error ? e.message : 'Simulation failed.'); }
    finally { setRunning(false); }
  }

  async function deleteProject() {
    if (!active) return;
    if (!window.confirm(`Delete "${active.name}" and its simulation history? This cannot be undone.`)) return;
    try {
      await api(`/api/projects/${active.id}`, { method: 'DELETE' });
      const remaining = projects.filter((p) => p.id !== active.id);
      setProjects(remaining);
      if (remaining[0]) await openProject(remaining[0]); else { setActiveId(null); setResult(null); }
      showToast('Project deleted.');
    } catch (e) { showToast(e instanceof Error ? e.message : 'Delete failed.'); }
  }

  async function renameProject() {
    if (!active) return;
    const name = window.prompt('Project name', active.name);
    if (!name || name.trim().length < 2) return;
    try {
      const data = await api<{ project: Project }>(`/api/projects/${active.id}`, {
        method: 'PUT', body: JSON.stringify({ name: name.trim() }),
      });
      setProjects((ps) => ps.map((p) => (p.id === active.id ? { ...p, name: data.project.name } : p)));
    } catch (e) { showToast(e instanceof Error ? e.message : 'Rename failed.'); }
  }

  const resultStale = !!result && (originId !== result.input.originId
    || Math.abs(intensity / 100 - result.input.intensity) > 0.001);
  const resultIndex = result ? history.findIndex((r) => r.result.ranAt === result.ranAt) : -1;
  const previousRun = resultIndex >= 0 ? history[resultIndex + 1] : undefined;
  const filtered = projects.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));
  const scoreColor = !result ? 'var(--ws-muted)' : result.resilienceScore >= 75 ? 'var(--ws-ok)'
    : result.resilienceScore >= 50 ? '#c99327' : '#e8490f';

  type PaletteAction = {
    id: string;
    label: string;
    hint: string;
    keywords: string;
    disabled?: boolean;
    run: () => void;
  };

  const paletteActions: PaletteAction[] = [
    {
      id: 'run', label: 'Run the cascade', hint: 'Simulate', keywords: 'simulate failure monte carlo',
      disabled: !active || !originId || running,
      run: () => { setTab('simulate'); void runSimulation(); },
    },
    {
      id: 'focus', label: focusMode ? 'Exit focus mode' : 'Focus mode', hint: 'F',
      keywords: 'fullscreen diagram expand',
      run: () => setFocusMode((v) => !v),
    },
    {
      id: 'layout', label: 'Auto-layout diagram', hint: 'A', keywords: 'arrange layers tidy organize',
      disabled: !active || active.topology.nodes.length === 0,
      run: applyAutoLayout,
    },
    ...(Object.keys(KIND_META) as NodeKind[]).map((kind) => ({
      id: `add-${kind}`,
      label: `Add ${KIND_META[kind].label.toLowerCase()}`,
      hint: 'Component',
      keywords: `new node ${kind} ${KIND_META[kind].blurb}`,
      disabled: !active,
      run: () => addNode(kind),
    })),
    {
      id: 'link', label: connectFrom ? 'Cancel link mode' : 'Link dependency', hint: 'L',
      keywords: 'connect edge depends',
      run: toggleLinkMode,
    },
    {
      id: 'undo', label: 'Undo topology edit', hint: 'Ctrl+Z', keywords: 'revert back',
      disabled: past.length === 0, run: undo,
    },
    {
      id: 'redo', label: 'Redo topology edit', hint: 'Ctrl+Shift+Z', keywords: 'forward again',
      disabled: future.length === 0, run: redo,
    },
    {
      id: 'theme', label: 'Toggle theme', hint: 'Dark / light', keywords: 'dark light mode appearance',
      run: () => window.dispatchEvent(new Event('faultline:toggle-theme')),
    },
    {
      id: 'minimap', label: showMinimap ? 'Hide minimap' : 'Show minimap', hint: 'M',
      keywords: 'map overview navigation',
      run: toggleMinimap,
    },
    {
      id: 'export-png', label: 'Export diagram as PNG', hint: 'Download', keywords: 'image picture save',
      disabled: !active, run: () => void exportDiagram('png'),
    },
    {
      id: 'export-svg', label: 'Export diagram as SVG', hint: 'Download', keywords: 'vector image save',
      disabled: !active, run: () => void exportDiagram('svg'),
    },
    ...projects
      .filter((p) => p.id !== activeId)
      .map((p) => ({
        id: `project-${p.id}`,
        label: `Switch to ${p.name}`,
        hint: 'Project',
        keywords: `open project system ${p.description}`,
        run: () => void openProject(p),
      })),
    ...(active?.topology.nodes ?? []).map((n) => ({
      id: `select-${n.id}`,
      label: `Select ${n.label}`,
      hint: KIND_META[n.kind].label,
      keywords: `inspect component node ${n.kind}`,
      run: () => { setSelectedId(n.id); setSelectedEdgeId(null); setTab('inspect'); },
    })),
    {
      id: 'shortcuts', label: 'Keyboard shortcuts', hint: '?', keywords: 'help keys bindings',
      run: () => setShowShortcuts(true),
    },
  ];

  const paletteResults = paletteActions
    .map((action, order) => {
      const score = fuzzyScore(paletteQuery, `${action.label} ${action.keywords}`);
      return score === null ? null : { action, order, score };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => (paletteQuery.trim() ? b.score - a.score || a.order - b.order : a.order - b.order))
    .map((entry) => entry.action);
  const paletteActiveIndex = Math.min(paletteIndex, Math.max(0, paletteResults.length - 1));

  function runPaletteAction(action: PaletteAction | undefined) {
    if (!action || action.disabled) return;
    setPaletteOpen(false);
    setPaletteQuery('');
    setPaletteIndex(0);
    action.run();
  }

  return (
    <div className={`workspace ${focusMode ? 'focus-mode' : ''}`}>
      <header className="ws-header">
        <Wordmark />
        <div className="who">
          <span className="avatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase()}</span>
          <span className="who-meta"><strong>{user.name}</strong><span>{user.email}</span></span>
          <ThemeToggle />
          <button className="btn ghost small" onClick={async () => {
            await fetch('/api/auth/logout', { method: 'POST' });
            router.push('/'); router.refresh();
          }}>Sign out</button>
        </div>
      </header>

      <div className={`ws-grid ${leftCollapsed ? 'left-collapsed' : ''} ${rightCollapsed ? 'right-collapsed' : ''}`}>
        <aside className={`ws-side ${leftCollapsed ? 'collapsed' : ''}`} aria-label="Projects">
          {leftCollapsed ? (
            <>
              <button className="rail-toggle" onClick={toggleLeft}
                aria-label="Expand projects panel" title="Expand projects panel ([)">»</button>
              <span className="rail-strip-label" aria-hidden="true">Systems</span>
            </>
          ) : (
          <>
          <div className="side-head">
            <div className="side-head-row">
              <h2>Surveyed systems</h2>
              <button className="rail-toggle" onClick={toggleLeft}
                aria-label="Collapse projects panel" title="Collapse projects panel ([)">«</button>
            </div>
            <input className="search-box" type="search" placeholder="Search projects…"
              value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search projects" />
          </div>
          {loading && <p className="side-note">Loading your systems…</p>}
          {!loading && filtered.length === 0 && (
            <p className="side-note">
              {projects.length === 0 ? 'No systems yet. Start from a template below.' : 'Nothing matches that search.'}
            </p>
          )}
          {filtered.map((p) => (
            <button key={p.id} className={`project-item ${p.id === activeId ? 'active' : ''}`}
              onClick={() => void openProject(p)}>
              <b>{p.name}</b>
              <span>{p.description}</span>
              <span className="meta">{p.topology.nodes.length} components · {p.topology.edges.length} dependencies</span>
            </button>
          ))}
          <div className="new-project">
            <h2>New survey</h2>
            {TEMPLATES.map((t) => (
              <button key={t.id} className="template-btn" onClick={() => void createFromTemplate(t.id)}>
                <span className="template-plus" aria-hidden="true">+</span>
                <span className="template-copy">{t.name}
                  <span>{t.topology.nodes.length} components · ready to break</span>
                </span>
              </button>
            ))}
          </div>
          </>
          )}
        </aside>

        <main className="ws-main">
          {!active ? (
            <div className="empty">
              <h3>No system selected</h3>
              <p>Pick a surveyed system on the left, or start a new one from a template.</p>
            </div>
          ) : (
            <>
              <div className="ws-title">
                <h1 title={active.description}>{active.name}</h1>
                <span className="ws-save-state" aria-live="polite">
                  <span className={`status-dot ${saveState === 'saved' ? '' : saveState}`} aria-hidden="true" />
                  {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving' : 'Unsaved'}
                </span>
                {warnings.length > 0 && (
                  <div className="topo-warnings" aria-label="Topology checks">
                    <span className="topo-warnings-label">Checks</span>
                    {warnings.map((w) => (
                      <button key={w.id} className="warning-chip" disabled={!w.nodeId}
                        title={w.nodeId ? 'Select this component' : undefined}
                        onClick={() => { if (w.nodeId) { setSelectedId(w.nodeId); setSelectedEdgeId(null); setTab('inspect'); } }}>
                        ⚠ {w.text}
                      </button>
                    ))}
                  </div>
                )}
                <div className="ws-actions">
                  <button className="btn ghost small" onClick={() => void renameProject()}>Rename</button>
                  <a className="btn ghost small" href={`/api/projects/${active.id}/export`}>Export report</a>
                  <button className="btn ghost small" onClick={() => void deleteProject()}>Delete</button>
                </div>
              </div>

              <div className="toolbar" role="toolbar" aria-label="Add components">
                {(Object.keys(KIND_META) as NodeKind[]).map((kind) => (
                  <button key={kind} className="chip" onClick={() => addNode(kind)}
                    title={KIND_META[kind].blurb}>+ {KIND_META[kind].label}</button>
                ))}
                <span className="toolbar-divider" aria-hidden="true" />
                <button className={`chip ${connectFrom ? 'on' : ''}`} title="Link dependency (L)"
                  onClick={() => {
                    if (connectFrom) setConnectFrom(null);
                    else if (selectedId) setConnectFrom(selectedId);
                    else showToast('Select the dependent component first, then press Link.');
                  }}>
                  {connectFrom ? 'Click the dependency…' : 'Link dependency'}
                </button>
                <span className="toolbar-divider" aria-hidden="true" />
                <button className="chip" onClick={undo} disabled={past.length === 0}
                  title="Undo topology edit (Ctrl+Z)" aria-label="Undo topology edit">↩ Undo</button>
                <button className="chip" onClick={redo} disabled={future.length === 0}
                  title="Redo topology edit (Ctrl+Shift+Z)" aria-label="Redo topology edit">↪ Redo</button>
                <button className={`chip ${snap ? 'on' : ''}`} onClick={() => setSnap((v) => !v)}
                  aria-pressed={snap} title="Snap dragged components to a 20px grid">Snap</button>
                <button className="chip" onClick={() => setShowShortcuts(true)}
                  title="Keyboard shortcuts (?)" aria-label="Show keyboard shortcuts">?</button>
                <span className="toolbar-divider" aria-hidden="true" />
                <button className={`chip ${focusMode ? 'on' : ''}`} onClick={() => setFocusMode((v) => !v)}
                  aria-pressed={focusMode}
                  title="Focus mode: diagram near full screen (F, Esc to exit)">
                  {focusMode ? 'Exit focus' : 'Focus'}
                </button>
                <button className={`chip ${rightCollapsed ? 'on' : ''}`} onClick={toggleRight}
                  aria-pressed={rightCollapsed}
                  title="Toggle simulate panel (])">Panel</button>
                <span className="toolbar-divider" aria-hidden="true" />
                <button className="chip" onClick={applyAutoLayout}
                  title="Auto-layout: arrange in dependency layers (A)"
                  aria-label="Auto-layout diagram">Layout</button>
                <button className={`chip ${showMinimap ? 'on' : ''}`} onClick={toggleMinimap}
                  aria-pressed={showMinimap}
                  title="Toggle minimap (M)">Map</button>
                <button className="chip" onClick={() => void exportDiagram('png')}
                  title="Export diagram as PNG at 2x scale"
                  aria-label="Export diagram as PNG">PNG</button>
                <button className="chip" onClick={() => void exportDiagram('svg')}
                  title="Export diagram as SVG"
                  aria-label="Export diagram as SVG">SVG</button>
                <span className="hint">Ctrl+K commands · drag to arrange · scroll to zoom · F focus</span>
              </div>

              <div className="canvas-wrap">
                <TopologyCanvas
                  ref={canvasRef}
                  topology={active.topology}
                  fitKey={active.id}
                  fitSignal={fitSignal}
                  showMinimap={showMinimap}
                  selectedId={selectedId}
                  selectedEdgeId={selectedEdgeId}
                  connectFrom={connectFrom}
                  snap={snap}
                  states={states}
                  onSelect={(id) => { setSelectedId(id); if (id) setSelectedEdgeId(null); }}
                  onSelectEdge={(id) => {
                    setSelectedEdgeId(id);
                    if (id) { setSelectedId(null); setTab('inspect'); }
                  }}
                  onActivate={activateNode}
                  onDragStart={pushHistory}
                  onMove={(id, x, y) => mutateTopology({
                    ...active.topology,
                    nodes: active.topology.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
                  }, { skipHistory: true })}
                />
              </div>

              {result ? (
                <section className={`replay-bar ${replayOpen ? 'open' : ''} ${replayPulse ? 'pulse' : ''}`}
                  aria-label="Cascade replay">
                  {replayOpen && (
                    <div className="replay-overlay">
                      <p className="replay-overlay-meta">
                        Median of {result.input.runs} runs. Events up to wave {wave} of {result.maxWave}.
                      </p>
                      <ul className="event-list">
                        {result.timeline.filter((ev) => ev.wave <= wave).map((ev, i) => {
                          const node = active.topology.nodes.find((n) => n.id === ev.nodeId);
                          return (
                            <li key={i}>
                              <span className="w">W{ev.wave}</span>
                              <span>
                                <strong>{node?.label ?? ev.nodeId}</strong>{' '}
                                <span className={ev.state === 'down' ? 'st-down' : 'st-degraded'}>
                                  {ev.state.toUpperCase()}
                                </span>
                                <span className="why">{ev.reason} · p={ev.probability}</span>
                              </span>
                            </li>
                          );
                        })}
                        {result.timeline.filter((ev) => ev.wave <= wave).length === 0 && (
                          <li><span className="why">Nothing has fallen yet at wave {wave}.</span></li>
                        )}
                      </ul>
                    </div>
                  )}
                  <div className="replay-strip">
                    <h3 title={`Cascade replay, ${result.originLabel} fails`}>
                      Cascade replay, {result.originLabel} fails
                    </h3>
                    <div className="timeline-controls">
                      <button className="play-btn" aria-label={playing ? 'Pause replay' : 'Play replay'}
                        onClick={() => {
                          if (!playing && wave >= result.maxWave) setWave(0);
                          setPlaying(!playing);
                        }}>
                        {playing ? '❚❚' : '▶'}
                      </button>
                      <input type="range" min={0} max={result.maxWave} step={1} value={wave}
                        aria-label="Cascade wave"
                        onChange={(e) => { setWave(Number(e.target.value)); setPlaying(false); }} />
                      <span className="wave-label">WAVE {wave} / {result.maxWave}</span>
                    </div>
                    <button className="rail-toggle replay-toggle" onClick={toggleReplay}
                      aria-expanded={replayOpen}
                      aria-label={replayOpen ? 'Hide cascade events' : 'Show cascade events'}
                      title={replayOpen ? 'Hide events' : 'Show wave events'}>
                      {replayOpen ? '▾' : '▴'}
                    </button>
                  </div>
                </section>
              ) : (
                <div className="replay-hint" aria-hidden="true">
                  <span className="replay-hint-dot" />
                  Run a cascade to replay it wave by wave here. Hover a component to trace its dependencies.
                </div>
              )}
            </>
          )}
        </main>

        <aside className="ws-panel" aria-label="Simulation and inspection">
          <div className="tabs" role="tablist">
            {(['simulate', 'inspect', 'history'] as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t}
                className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {t === 'simulate' ? 'Simulate' : t === 'inspect' ? 'Inspect' : 'History'}
              </button>
            ))}
            <button className="rail-toggle panel-hide" onClick={toggleRight}
              aria-label="Hide simulate panel" title="Hide panel (])">»</button>
          </div>

          {tab === 'simulate' && active && (
            <>
              <section className="panel-card sim-console" aria-label="Cascade controls">
                <div className="sim-title-row">
                  <h3>Break one thing</h3>
                  <span className="sim-title-meta">seed 42</span>
                </div>
                <p className="sim-lede">Choose the origin. Everything else is evidence.</p>

                <div className="sim-section">
                  <SectionHead index="01" title="Scenario" aside="preset" />
                  <div className="preset-grid" role="group" aria-label="Scenario presets">
                    {scenarioPresets().map((preset) => (
                      <button key={preset.id} type="button"
                        className={`preset-tile ${activePreset === preset.id ? 'on' : ''}`}
                        aria-pressed={activePreset === preset.id}
                        disabled={!!preset.disabledReason}
                        title={preset.disabledReason ?? `Apply preset: ${preset.label}`}
                        onClick={() => { preset.apply(); setActivePreset(preset.id); }}>
                        <span className="preset-tile-label">{preset.label}</span>
                        <span className="preset-tile-sub">{preset.sub}</span>
                      </button>
                    ))}
                  </div>
                  {!result && (
                    <ol className="first-run sim-checklist" aria-label="Getting started">
                      <li className={originId ? 'done' : ''}>
                        <span className="step-mark" aria-hidden="true">{originId ? '✓' : '1'}</span>
                        <span><b>Pick the origin.</b> The component you secretly worry about at 3 a.m.</span>
                      </li>
                      <li>
                        <span className="step-mark" aria-hidden="true">2</span>
                        <span><b>Run the cascade.</b> Then replay the median failure wave by wave.</span>
                      </li>
                      <li>
                        <span className="step-mark" aria-hidden="true">3</span>
                        <span><b>Apply the top fix and re-run.</b> Watch the resilience score move.</span>
                      </li>
                    </ol>
                  )}
                </div>

                <div className="sim-section">
                  <SectionHead index="02" title="Origin" aside={`${active.topology.nodes.length} components`} />
                  {active.topology.nodes.length > 8 && (
                    <input className="origin-search" type="search" value={originSearch}
                      onChange={(e) => setOriginSearch(e.target.value)}
                      placeholder="Filter components" aria-label="Filter origin components" />
                  )}
                  <div className="origin-list" role="group" aria-label="Failure origin" ref={originListRef}>
                    {originNodes.map((n) => {
                      const spare = Math.round(Math.max(0, Math.min(1,
                        1 - n.load / Math.max(1, n.capacity * n.replicas))) * 100);
                      const on = originId === n.id;
                      return (
                        <button key={n.id} type="button" aria-pressed={on} data-origin-id={n.id}
                          className={`origin-row ${on ? 'on' : ''}`}
                          title={`Fail ${n.label} (${KIND_META[n.kind].label})`}
                          onClick={() => {
                            setOriginId(n.id); setActivePreset(null);
                            setSelectedId(n.id); setSelectedEdgeId(null);
                          }}>
                          <OriginGlyph kind={n.kind} />
                          <span className="origin-row-main">
                            <span className="origin-row-label">{n.label}</span>
                            <span className="origin-row-kind">{KIND_META[n.kind].label}</span>
                          </span>
                          <span className="origin-row-meta"
                            title={`${n.replicas} replica${n.replicas === 1 ? '' : 's'} · criticality ${n.criticality}/5 · ${spare}% spare capacity`}>
                            ×{n.replicas} C{n.criticality} {spare}%
                          </span>
                        </button>
                      );
                    })}
                    {originNodes.length === 0 && (
                      <p className="origin-empty">No component matches that filter.</p>
                    )}
                  </div>
                </div>

                <div className="sim-section">
                  <SectionHead index="03" title="Severity" aside={severityWord} />
                  <div className="segmented" role="group" aria-label="Intensity presets">
                    {[25, 50, 75, 100].map((v) => (
                      <button key={v} type="button" aria-pressed={intensity === v}
                        className={intensity === v ? 'on' : ''}
                        onClick={() => { setIntensity(v); setActivePreset(null); }}>
                        {v}%
                      </button>
                    ))}
                  </div>
                  <div className="severity-readout" aria-live="polite">
                    <b>{intensity}%</b><span>{severityWord}</span>
                  </div>
                  <div className="severity-bar" aria-hidden="true">
                    <i style={{ width: `${intensity}%` }} />
                  </div>
                  <input id="intensity" className="severity-slider" type="range" min={10} max={100} step={5}
                    value={intensity} aria-label="Intensity, severity of the event"
                    onChange={(e) => { setIntensity(Number(e.target.value)); setActivePreset(null); }} />
                  <div className="range-row"><span>partial</span><span>total</span></div>
                </div>

                <div className="sim-section">
                  <SectionHead index="04" title="Run parameters" aside="monte carlo" />
                  <div className="sim-param">
                    <span className="sim-param-label" id="runs-label">Runs</span>
                    <div className="segmented" role="group" aria-labelledby="runs-label">
                      {[100, 500, 1000, 2000].map((v) => (
                        <button key={v} type="button" aria-pressed={runsCount === v}
                          className={runsCount === v ? 'on' : ''}
                          onClick={() => setRunsCount(v)}>
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="sim-param-grid">
                    <div className="sim-param">
                      <label className="sim-param-label" htmlFor="duration">Outage</label>
                      <div className="stepper">
                        <button type="button" aria-label="Decrease outage duration"
                          onClick={() => { setDuration((d) => Math.max(1, d - 5)); setActivePreset(null); }}>−</button>
                        <span className="stepper-value">
                          <input id="duration" type="number" min={1} max={10080} value={duration}
                            onChange={(e) => { setDuration(Number(e.target.value)); setActivePreset(null); }} />
                          <span>min</span>
                        </span>
                        <button type="button" aria-label="Increase outage duration"
                          onClick={() => { setDuration((d) => Math.min(10080, d + 5)); setActivePreset(null); }}>+</button>
                      </div>
                    </div>
                    <div className="sim-param">
                      <label className="sim-param-label" htmlFor="cost">Cost / min</label>
                      <div className="cost-input">
                        <span aria-hidden="true">₹</span>
                        <input id="cost" type="text" inputMode="numeric" value={cost.toLocaleString('en-IN')}
                          aria-label="Cost per minute of full outage in rupees"
                          onChange={(e) => {
                            const digits = e.target.value.replace(/[^0-9]/g, '');
                            setCost(digits ? Number(digits) : 0); setActivePreset(null);
                          }} />
                      </div>
                    </div>
                  </div>
                  <button className="btn signal run-btn sim-run" onClick={() => void runSimulation()} disabled={running}>
                    {running
                      ? <span className="spinner" aria-label="Simulating" />
                      : (<><span>Run the cascade</span><span className="sim-run-seed">seed 42</span></>)}
                  </button>
                </div>
              </section>

              {result ? (
                <div className="sim-results-wrap">
                  {resultStale && (
                    <div className="previous-run-tag" role="status">
                      Previous run · inputs changed, re-run to update
                    </div>
                  )}
                  <div className={`sim-results ${resultStale ? 'stale' : ''}`}>
                  <section className="panel-card res-section" aria-label="Resilience result">
                    <SectionHead index="05" title="Result" aside="seed 42" />
                    <div className="score-row">
                      <div className="score-dial">
                        <svg width="112" height="112" viewBox="0 0 118 118">
                          <circle cx="59" cy="59" r="50" fill="none" style={{ stroke: 'var(--ws-line)' }} strokeWidth="9" />
                          <circle cx="59" cy="59" r="50" fill="none" strokeWidth="9"
                            strokeLinecap="round" strokeDasharray={`${(result.resilienceScore / 100) * 314} 314`}
                            transform="rotate(-90 59 59)"
                            style={{ stroke: scoreColor, transition: 'stroke-dasharray 1.1s cubic-bezier(.22,1,.36,1)' }} />
                        </svg>
                        <div className="value"><span><b>{result.resilienceScore}</b><span>Resilience</span></span></div>
                      </div>
                      <div>
                        <h3>{result.originLabel} fails</h3>
                        <p>{result.resilienceScore >= 75
                          ? 'The failure mostly stays where it starts. This is what good looks like.'
                          : result.resilienceScore >= 50
                            ? 'Survivable, but the cascade travels further than it should.'
                            : 'One component takes the system with it. The fix list below is your next sprint.'}</p>
                        {previousRun && (
                          <div className="delta-chips" aria-label="Change since previous run">
                            <span className={`delta-chip ${result.resilienceScore >= previousRun.result.resilienceScore ? 'good' : 'bad'}`}>
                              score {result.resilienceScore - previousRun.result.resilienceScore >= 0 ? '+' : ''}
                              {result.resilienceScore - previousRun.result.resilienceScore} vs previous run
                            </span>
                            <span className={`delta-chip ${result.expectedCost <= previousRun.result.expectedCost ? 'good' : 'bad'}`}>
                              expected cost {result.expectedCost - previousRun.result.expectedCost > 0 ? '+' : result.expectedCost - previousRun.result.expectedCost < 0 ? '−' : ''}
                              {inr(Math.abs(result.expectedCost - previousRun.result.expectedCost))}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="metric-grid">
                      <div className="metric"><b>{Math.round(result.expectedBlastRadius * 100)}%</b><span>Expected blast radius</span></div>
                      <div className="metric"><b>{Math.round(result.p95BlastRadius * 100)}%</b><span>Worst-case (p95)</span></div>
                      <div className="metric"><b>{inr(result.expectedCost)}</b><span>Expected cost</span></div>
                      <div className="metric"><b>{inr(result.p95Cost)}</b><span>p95 cost</span></div>
                    </div>
                  </section>

                  <section className="panel-card res-section" aria-label="Component risk">
                    <SectionHead index="06" title="Who falls, and how often" aside={`${result.input.runs} runs`} />
                    <p className="insp-note">Share of runs ending down. Click a row to inspect.</p>
                    {result.nodeRisks.map((risk) => (
                      <button type="button" className="risk-row risk-row-btn" key={risk.nodeId}
                        title={`Inspect ${risk.label}`}
                        onClick={() => { setSelectedId(risk.nodeId); setSelectedEdgeId(null); setTab('inspect'); }}>
                        <div className="risk-head">
                          <b>{risk.label}</b>
                          <span className="pct">{Math.round(risk.downFrequency * 100)}% down</span>
                        </div>
                        <div className="risk-bar"><i style={{ width: `${Math.max(2, risk.downFrequency * 100)}%` }} /></div>
                        <div className="risk-tags">
                          {risk.isArticulation && <span className="hot">Single point of failure</span>}
                          <span>{Math.round(Math.max(0, risk.headroom) * 100)}% headroom</span>
                          {risk.betweenness > 0.55 && <span>High betweenness</span>}
                          {risk.degradedFrequency > 0.2 && <span>{Math.round(risk.degradedFrequency * 100)}% degraded</span>}
                        </div>
                      </button>
                    ))}
                  </section>

                  <section className="panel-card res-section" aria-label="Recommendations">
                    <SectionHead index="07" title="Harden in this order" aside="ranked" />
                    <p className="insp-note">Ranked by estimated resilience bought.</p>
                    {result.recommendations.length === 0 && (
                      <p>No structural weaknesses found for this failure. Try breaking something else.</p>
                    )}
                    {result.recommendations.map((rec, i) => {
                      const fix = applyFix(rec);
                      return (
                      <article className={`rec ${rec.severity}`} key={rec.id}>
                        <span className="rec-index" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                        <span className="sev">{rec.severity}</span>
                        <h4>{rec.title}</h4>
                        <p>{rec.detail}</p>
                        <span className="gain">≈ +{rec.estimatedGain} resilience points</span>
                        {fix && (
                          <button type="button" className="btn ghost small apply-fix" onClick={fix.run}>
                            {fix.label}
                          </button>
                        )}
                      </article>
                      );
                    })}
                  </section>
                  </div>
                </div>
              ) : null}
            </>
          )}

          {tab === 'inspect' && (
            selectedEdge && active ? (
              <section className="panel-card insp" aria-label="Dependency editor">
                <SectionHead index="01" title="Dependency" aside={selectedEdge.sync ? 'sync' : 'async'} />
                <div className="edge-head">
                  {(['source', 'target'] as const).map((end, i) => {
                    const node = active.topology.nodes.find((n) => n.id === selectedEdge[end]);
                    return (
                      <span key={end} className="edge-end-wrap">
                        {i === 1 && <span className="edge-arrow" aria-hidden="true">→</span>}
                        <button type="button" className="edge-end"
                          title={`Inspect ${node?.label ?? end}`}
                          onClick={() => { if (node) { setSelectedId(node.id); setSelectedEdgeId(null); } }}>
                          {node && <OriginGlyph kind={node.kind} />}
                          <span className="edge-end-main">
                            <span className="edge-end-label">{node?.label ?? 'Missing'}</span>
                            <span className="edge-end-role">{end === 'source' ? 'dependent' : 'dependency'}</span>
                          </span>
                        </button>
                      </span>
                    );
                  })}
                </div>
                <p className="insp-note">Failure travels backwards along this edge, from the dependency to the dependent.</p>
                <div className="sim-section">
                  <SectionHead index="02" title="Coupling" aside={selectedEdge.sync ? 'waits' : 'queues'} />
                  <div className="segmented" role="group" aria-label="Coupling type">
                    {([true, false] as const).map((sync) => (
                      <button key={String(sync)} type="button" aria-pressed={selectedEdge.sync === sync}
                        className={selectedEdge.sync === sync ? 'on' : ''}
                        onClick={() => {
                          if (selectedEdge.sync !== sync) mutateTopology({
                            ...active.topology,
                            edges: active.topology.edges.map((e) =>
                              e.id === selectedEdge.id ? { ...e, sync } : e),
                          });
                        }}>
                        {sync ? 'SYNC' : 'ASYNC'}
                      </button>
                    ))}
                  </div>
                  <p className="insp-note">
                    {selectedEdge.sync
                      ? 'Synchronous call. The dependent waits, so failure propagates hard.'
                      : 'Asynchronous, queue mediated. The dependent queues work, so failure mostly becomes delay.'}
                  </p>
                </div>
                <div className="insp-actions">
                  <button type="button" className="btn ghost small insp-action danger" onClick={deleteSelectedEdge}>
                    Delete dependency
                  </button>
                </div>
              </section>
            ) : selected && active ? (
              <section className="panel-card insp" aria-label="Component editor">
                <div className={`insp-head state-${states.get(selected.id) ?? 'healthy'}`}>
                  <span className="insp-glyph" aria-hidden="true"><OriginGlyph kind={selected.kind} /></span>
                  <span className="insp-head-main">
                    <input className="insp-title" value={selected.label} maxLength={60}
                      aria-label="Component name"
                      onChange={(e) => patchNode({ label: e.target.value })} />
                    <span className="insp-meta">
                      {KIND_META[selected.kind].label} · id {selected.id.slice(0, 6)} · C{selected.criticality}
                      {result ? ` · ${(states.get(selected.id) ?? 'healthy')}` : ''}
                    </span>
                  </span>
                </div>
                <p className="insp-note">{KIND_META[selected.kind].blurb}</p>

                <div className="sim-section">
                  <SectionHead index="01" title="Parameters" aside="autosaved" />
                  <div className="param-rows">
                    <div className="param-row">
                      <span className="param-label" id="insp-kind-label">Kind</span>
                      <select className="param-select" value={selected.kind} aria-labelledby="insp-kind-label"
                        onChange={(e) => patchNode({ kind: e.target.value as NodeKind })}>
                        {(Object.keys(KIND_META) as NodeKind[]).map((k) => (
                          <option key={k} value={k}>{KIND_META[k].label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="param-row">
                      <span className="param-label" id="insp-replicas-label">Replicas</span>
                      <div className="stepper param-stepper" role="group" aria-labelledby="insp-replicas-label">
                        <button type="button" aria-label="Decrease replicas"
                          onClick={() => patchNode({ replicas: Math.max(1, selected.replicas - 1) })}>−</button>
                        <span className="stepper-value"><b>{selected.replicas}</b></span>
                        <button type="button" aria-label="Increase replicas"
                          onClick={() => patchNode({ replicas: Math.min(50, selected.replicas + 1) })}>+</button>
                      </div>
                    </div>
                    <div className="param-row">
                      <label className="param-label" htmlFor="insp-capacity">Capacity / replica</label>
                      <span className="param-input">
                        <input id="insp-capacity" type="number" min={1} value={selected.capacity}
                          onChange={(e) => patchNode({ capacity: Math.max(1, Number(e.target.value) || 1) })} />
                        <span aria-hidden="true">rps</span>
                      </span>
                    </div>
                    <div className="param-row">
                      <label className="param-label" htmlFor="insp-load">Baseline load</label>
                      <span className="param-input">
                        <input id="insp-load" type="number" min={0} value={selected.load}
                          onChange={(e) => patchNode({ load: Math.max(0, Number(e.target.value) || 0) })} />
                        <span aria-hidden="true">rps</span>
                      </span>
                    </div>
                    <div className="param-row">
                      <span className="param-label" id="insp-crit-label">Criticality</span>
                      <div className="segmented param-seg" role="group" aria-labelledby="insp-crit-label">
                        {[1, 2, 3, 4, 5].map((v) => (
                          <button key={v} type="button" aria-pressed={selected.criticality === v}
                            aria-label={`Criticality ${v} of 5`}
                            className={selected.criticality === v ? 'on' : ''}
                            onClick={() => patchNode({ criticality: v })}>
                            C{v}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="param-row headroom-row">
                      <span className="param-label">Headroom</span>
                      <span className="headroom-cell">
                        <span className="headroom-bar" aria-hidden="true">
                          <i className={
                            (1 - selected.load / Math.max(1, selected.capacity * selected.replicas)) >= 0.4 ? 'ok'
                              : (1 - selected.load / Math.max(1, selected.capacity * selected.replicas)) >= 0.15 ? 'warn' : 'bad'}
                            style={{ width: `${Math.max(0, Math.min(100,
                              (1 - selected.load / Math.max(1, selected.capacity * selected.replicas)) * 100))}%` }} />
                        </span>
                        <b>{Math.round((1 - selected.load / Math.max(1, selected.capacity * selected.replicas)) * 100)}%</b>
                      </span>
                    </div>
                  </div>
                  <p className="insp-note">Spare capacity at baseline load, across all replicas.</p>
                </div>

                <div className="sim-section">
                  <SectionHead index="02" title="Connections"
                    aside={`${active.topology.edges.filter((e) => e.source === selected.id || e.target === selected.id).length} edges`} />
                  {active.topology.edges.filter((e) => e.source === selected.id || e.target === selected.id).length === 0 && (
                    <p className="insp-empty">NO CONNECTIONS · use Link dependency in the toolbar (L)</p>
                  )}
                  {([
                    { title: 'Depends on', edges: active.topology.edges.filter((e) => e.source === selected.id) },
                    { title: 'Needed by', edges: active.topology.edges.filter((e) => e.target === selected.id) },
                  ]).map((group) => group.edges.length > 0 && (
                    <div key={group.title} className="conn-group">
                      <span className="conn-group-title">{group.title}</span>
                      {group.edges.map((edge) => {
                        const other = active.topology.nodes.find((n) =>
                          n.id === (edge.source === selected.id ? edge.target : edge.source));
                        if (!other) return null;
                        return (
                          <div key={edge.id} className="conn-row">
                            <button type="button" className="conn-main"
                              title={`Inspect ${other.label}`}
                              onClick={() => { setSelectedId(other.id); setSelectedEdgeId(null); }}>
                              <OriginGlyph kind={other.kind} />
                              <span className="conn-label">{other.label}</span>
                              <span className="conn-kind">{KIND_META[other.kind].label}</span>
                            </button>
                            <button type="button" aria-pressed={edge.sync}
                              className={`conn-tag ${edge.sync ? 'sync' : 'async'}`}
                              title={`Toggle coupling with ${other.label}`}
                              aria-label={`${edge.sync ? 'Synchronous' : 'Asynchronous'} connection with ${other.label}, toggle`}
                              onClick={() => mutateTopology({
                                ...active.topology,
                                edges: active.topology.edges.map((e) =>
                                  e.id === edge.id ? { ...e, sync: !e.sync } : e),
                              })}>
                              {edge.sync ? 'SYNC' : 'ASYNC'}
                            </button>
                            <button type="button" className="conn-remove"
                              aria-label={`Remove connection with ${other.label}`}
                              title={`Remove connection with ${other.label}`}
                              onClick={() => mutateTopology({
                                ...active.topology,
                                edges: active.topology.edges.filter((e) => e.id !== edge.id),
                              })}>✕</button>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>

                <div className="insp-actions">
                  <button type="button" className="btn ghost small insp-action" onClick={duplicateSelected}>
                    Duplicate
                  </button>
                  <button type="button" className="btn ghost small insp-action danger" onClick={deleteSelected}>
                    Remove component
                  </button>
                </div>
              </section>
            ) : (
              <section className="panel-card insp insp-empty-state" aria-label="Nothing selected">
                <SectionHead index="00" title="Inspect" aside="no selection" />
                <p className="insp-empty">NO COMPONENT SELECTED</p>
                <p className="insp-note">
                  Click a component or a dependency edge on the canvas. Replicas, capacity, load
                  and criticality are the four numbers the cascade actually respects.
                </p>
                <dl className="insp-keys">
                  <div><dt>Click node</dt><dd>edit parameters</dd></div>
                  <div><dt>Click edge</dt><dd>edit coupling</dd></div>
                  <div><dt><kbd>L</kbd></dt><dd>link dependency</dd></div>
                  <div><dt><kbd>Del</kbd></dt><dd>delete selection</dd></div>
                  <div><dt><kbd>Ctrl</kbd>+<kbd>K</kbd></dt><dd>select by name</dd></div>
                </dl>
              </section>
            )
          )}

          {tab === 'history' && (
            <section className="panel-card hist" aria-label="Simulation history">
              <SectionHead index="01" title="Run ledger" aside={`${history.length} runs`} />
              <p className="insp-note">Every cascade run on this system, newest first. Click a row to replay it.</p>
              {history.length === 0 && (
                <p className="insp-empty">NO RUNS YET · the first one is the memorable one</p>
              )}
              <div className="hist-list">
                {history.map((run, i) => {
                  const score = run.result.resilienceScore;
                  const band = score >= 75 ? 'ok' : score >= 50 ? 'warn' : 'bad';
                  const older = history[i + 1];
                  const delta = older ? score - older.result.resilienceScore : null;
                  const current = result !== null
                    && result.ranAt === run.result.ranAt
                    && result.originLabel === run.result.originLabel;
                  return (
                    <button key={run.id} type="button"
                      className={`hist-row ${current ? 'current' : ''}`}
                      aria-current={current ? 'true' : undefined}
                      title={`Replay: ${run.result.originLabel} fails, score ${score}`}
                      onClick={() => {
                        if (active?.topology.nodes.some((n) => n.id === run.result.input.originId)) {
                          setOriginId(run.result.input.originId);
                        }
                        setIntensity(Math.round(run.result.input.intensity * 100));
                        setRunsCount(run.result.input.runs);
                        setDuration(run.result.input.durationMinutes);
                        setCost(run.result.input.costPerMinute);
                        setResult(run.result); setWave(run.result.maxWave); setTab('simulate');
                      }}>
                      <span className={`hist-score ${band}`}>{score}</span>
                      <span className="hist-main">
                        <span className="hist-origin">{run.result.originLabel} fails</span>
                        <span className="hist-meta">
                          {Math.round(run.result.input.intensity * 100)}% · {run.result.input.runs} runs ·{' '}
                          {run.result.input.durationMinutes} min · blast {Math.round(run.result.expectedBlastRadius * 100)}%
                        </span>
                        <span className="hist-meta">
                          {new Date(run.createdAt).toLocaleString('en-IN', {
                            day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
                          })}
                        </span>
                      </span>
                      {delta !== null && (
                        <span className={`hist-delta ${delta >= 0 ? 'good' : 'bad'}`}
                          title="Score change vs next older run">
                          {delta >= 0 ? '+' : ''}{delta}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </aside>
      </div>

      <footer className="status-bar" aria-label="Workspace status">
        <span className="status-save" aria-live="polite">
          <span className={`status-dot ${saveState === 'saved' ? '' : saveState}`} aria-hidden="true" />
          {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving' : 'Unsaved changes'}
        </span>
        <span>{active ? `${active.topology.nodes.length} components` : '0 components'}</span>
        <span className="status-optional">{active ? `${active.topology.edges.length} dependencies` : '0 dependencies'}</span>
        <span className="status-optional">
          {selected ? `Selected: ${selected.label}`
            : selectedEdge ? 'Selected: dependency' : 'No selection'}
        </span>
        <span className="status-optional">{warnings.length === 0 ? 'Topology checks pass' : `${warnings.length} topology check${warnings.length === 1 ? '' : 's'}`}</span>
        <span className="status-optional">Seed 42</span>
        <span className="status-hint">Ctrl+K commands · F focus · A layout · M map · [ ] rails · ? shortcuts</span>
      </footer>

      {showShortcuts && (
        <div className="modal-backdrop" onClick={() => setShowShortcuts(false)}>
          <div className="shortcuts-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts"
            onClick={(e) => e.stopPropagation()}>
            <div className="shortcuts-head">
              <h3>Keyboard shortcuts</h3>
              <button className="chip" aria-label="Close shortcuts" autoFocus
                onClick={() => setShowShortcuts(false)}>✕</button>
            </div>
            <dl className="shortcuts-list">
              <div><dt><kbd>Ctrl</kbd>+<kbd>K</kbd></dt><dd>Command palette: run, add, export, switch, select</dd></div>
              <div><dt><kbd>A</kbd></dt><dd>Auto-layout in dependency layers</dd></div>
              <div><dt><kbd>M</kbd></dt><dd>Toggle minimap</dd></div>
              <div><dt><kbd>L</kbd></dt><dd>Link dependency from the selected component</dd></div>
              <div><dt><kbd>Del</kbd></dt><dd>Delete selected component or dependency</dd></div>
              <div><dt><kbd>Ctrl</kbd>+<kbd>Z</kbd></dt><dd>Undo topology edit</dd></div>
              <div><dt><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd></dt><dd>Redo topology edit</dd></div>
              <div><dt><kbd>F</kbd></dt><dd>Focus mode: diagram near full screen</dd></div>
              <div><dt><kbd>[</kbd> / <kbd>]</kbd></dt><dd>Collapse or expand the left and right panels</dd></div>
              <div><dt><kbd>Esc</kbd></dt><dd>Exit focus mode, cancel link mode or clear selection</dd></div>
              <div><dt><kbd>?</kbd></dt><dd>Toggle this panel</dd></div>
              <div><dt>Scroll</dt><dd>Zoom canvas toward the cursor</dd></div>
              <div><dt>Drag canvas</dt><dd>Pan. Double-click empty canvas to fit the diagram.</dd></div>
              <div><dt>Hover node</dt><dd>Highlight its dependents and dependencies</dd></div>
            </dl>
          </div>
        </div>
      )}

      {paletteOpen && (
        <div className="modal-backdrop palette-backdrop" onClick={() => setPaletteOpen(false)}>
          <div className="command-palette" role="dialog" aria-modal="true" aria-label="Command palette"
            onClick={(e) => e.stopPropagation()}>
            <div className="palette-head">
              <span className="palette-kicker" aria-hidden="true">⌘K</span>
              <input ref={paletteInputRef} className="palette-input" type="text"
                value={paletteQuery} placeholder="Run a command, switch project, select component…"
                aria-label="Search commands"
                role="combobox" aria-expanded="true" aria-controls="palette-list"
                aria-activedescendant={paletteResults[paletteActiveIndex]
                  ? `palette-option-${paletteResults[paletteActiveIndex].id}` : undefined}
                onChange={(e) => { setPaletteQuery(e.target.value); setPaletteIndex(0); }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setPaletteIndex((i) => Math.min(paletteResults.length - 1, i + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setPaletteIndex((i) => Math.max(0, i - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    runPaletteAction(paletteResults[paletteActiveIndex]);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setPaletteOpen(false);
                  }
                }} />
              <kbd className="palette-esc">Esc</kbd>
            </div>
            <div className="palette-list" id="palette-list" role="listbox"
              aria-label="Commands" ref={paletteListRef}>
              {paletteResults.length === 0 && (
                <p className="palette-empty">No command matches “{paletteQuery}”.</p>
              )}
              {paletteResults.map((action, i) => (
                <button key={action.id} type="button"
                  id={`palette-option-${action.id}`}
                  role="option" aria-selected={i === paletteActiveIndex}
                  data-active={i === paletteActiveIndex}
                  className={`palette-item ${i === paletteActiveIndex ? 'active' : ''}`}
                  disabled={action.disabled}
                  onMouseEnter={() => setPaletteIndex(i)}
                  onClick={() => runPaletteAction(action)}>
                  <span className="palette-label">{action.label}</span>
                  <span className="palette-hint">{action.hint}</span>
                </button>
              ))}
            </div>
            <div className="palette-foot" aria-hidden="true">
              <span>↑↓ navigate</span><span>Enter run</span><span>Esc close</span>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
