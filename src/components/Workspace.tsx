'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import TopologyCanvas from './TopologyCanvas';
import { Wordmark } from './Logo';
import ThemeToggle from './ThemeToggle';
import { TEMPLATES } from '@/lib/templates';
import { KIND_META, type NodeKind, type NodeState, type Project, type SavedRun, type SimulationResult, type Topology } from '@/lib/types';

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

export default function Workspace({ user }: { user: User }) {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  const active = projects.find((p) => p.id === activeId) ?? null;
  const selected = active?.topology.nodes.find((n) => n.id === selectedId) ?? null;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3600);
  }, []);

  const loadHistory = useCallback(async (projectId: string) => {
    try {
      const data = await api<{ runs: SavedRun[] }>(`/api/projects/${projectId}/runs`);
      setHistory(data.runs);
      if (data.runs[0]) { setResult(data.runs[0].result); setWave(data.runs[0].result.maxWave); }
      else setResult(null);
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
          await loadHistory(data.projects[0].id);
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

  function mutateTopology(next: Topology) {
    if (!active) return;
    setProjects((ps) => ps.map((p) => (p.id === active.id ? { ...p, topology: next } : p)));
    setSaveState('dirty');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const projectId = active.id;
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

  async function openProject(project: Project) {
    setActiveId(project.id);
    setSelectedId(null); setConnectFrom(null); setResult(null); setWave(0);
    setOriginId(project.topology.nodes.find((n) => n.kind === 'database')?.id
      ?? project.topology.nodes[0]?.id ?? '');
    await loadHistory(project.id);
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
      x: 300 + (active.topology.nodes.length % 5) * 130,
      y: 150 + (active.topology.nodes.length % 4) * 110,
      replicas: kind === 'database' ? 1 : 2, capacity: 800, load: 400, criticality: 3,
    };
    mutateTopology({ ...active.topology, nodes: [...active.topology.nodes, node] });
    setSelectedId(node.id); setTab('inspect');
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
    setSelectedId(id);
  }

  function patchNode(patch: Partial<Topology['nodes'][number]>) {
    if (!active || !selected) return;
    mutateTopology({
      ...active.topology,
      nodes: active.topology.nodes.map((n) => (n.id === selected.id ? { ...n, ...patch } : n)),
    });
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

  const filtered = projects.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));
  const scoreColor = !result ? 'var(--ws-muted)' : result.resilienceScore >= 75 ? 'var(--ws-ok)'
    : result.resilienceScore >= 50 ? '#c99327' : '#e8490f';

  return (
    <div className="workspace">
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

      <div className="ws-grid">
        <aside className="ws-side" aria-label="Projects">
          <h2>Surveyed systems</h2>
          <input className="search-box" type="search" placeholder="Search projects…"
            value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search projects" />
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
                <div>
                  <h1>{active.name}</h1>
                  <p>{active.description}</p>
                </div>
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
                <button className={`chip ${connectFrom ? 'on' : ''}`}
                  onClick={() => {
                    if (connectFrom) setConnectFrom(null);
                    else if (selectedId) setConnectFrom(selectedId);
                    else showToast('Select the dependent component first, then press Link.');
                  }}>
                  {connectFrom ? 'Click the dependency…' : 'Link dependency'}
                </button>
                <span className="hint">drag to arrange · click to inspect · link to connect</span>
              </div>

              <div className="canvas-wrap">
                <TopologyCanvas
                  topology={active.topology}
                  selectedId={selectedId}
                  connectFrom={connectFrom}
                  states={states}
                  onSelect={setSelectedId}
                  onActivate={activateNode}
                  onMove={(id, x, y) => mutateTopology({
                    ...active.topology,
                    nodes: active.topology.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
                  })}
                />
              </div>

              {result && (
                <section className="panel-card replay-card" aria-label="Cascade replay">
                  <h3>Cascade replay, {result.originLabel} fails</h3>
                  <p>Scrub the timeline or press play. Each wave is one hop of failure travelling
                    backwards through dependents. This is the median of {result.input.runs} runs.</p>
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
                  </ul>
                </section>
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
          </div>

          {tab === 'simulate' && active && (
            <>
              <section className="panel-card">
                <h3>Break one thing</h3>
                <p>Choose the origin. Everything else is evidence.</p>
                <div style={{ height: 14 }} />
                <div className="dark-field">
                  <label htmlFor="origin">Failure starts at</label>
                  <select id="origin" value={originId} onChange={(e) => setOriginId(e.target.value)}>
                    {active.topology.nodes.map((n) => (
                      <option key={n.id} value={n.id}>{n.label} ({KIND_META[n.kind].label})</option>
                    ))}
                  </select>
                </div>
                <div className="dark-field">
                  <label htmlFor="intensity">Intensity, severity of the event</label>
                  <input id="intensity" type="range" min={10} max={100} step={5} value={intensity}
                    onChange={(e) => setIntensity(Number(e.target.value))} />
                  <div className="range-row"><span>partial</span><span>{intensity}%</span><span>total</span></div>
                </div>
                <div className="two-col">
                  <div className="dark-field">
                    <label htmlFor="runs">Monte Carlo runs</label>
                    <select id="runs" value={runsCount} onChange={(e) => setRunsCount(Number(e.target.value))}>
                      {[100, 250, 500, 1000, 2000].map((v) => <option key={v} value={v}>{v}</option>)}
                    </select>
                  </div>
                  <div className="dark-field">
                    <label htmlFor="duration">Outage minutes</label>
                    <input id="duration" type="number" min={1} max={10080} value={duration}
                      onChange={(e) => setDuration(Number(e.target.value))} />
                  </div>
                </div>
                <div className="dark-field">
                  <label htmlFor="cost">Cost per minute of full outage (₹)</label>
                  <input id="cost" type="number" min={0} value={cost}
                    onChange={(e) => setCost(Number(e.target.value))} />
                </div>
                <button className="btn signal run-btn" onClick={() => void runSimulation()} disabled={running}>
                  {running ? <span className="spinner" aria-label="Simulating" /> : 'Run the cascade →'}
                </button>
              </section>

              {result ? (
                <>
                  <section className="panel-card" aria-label="Resilience result">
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
                      </div>
                    </div>
                    <div className="metric-grid">
                      <div className="metric"><b>{Math.round(result.expectedBlastRadius * 100)}%</b><span>Expected blast radius</span></div>
                      <div className="metric"><b>{Math.round(result.p95BlastRadius * 100)}%</b><span>Worst-case (p95)</span></div>
                      <div className="metric"><b>{inr(result.expectedCost)}</b><span>Expected cost</span></div>
                      <div className="metric"><b>{inr(result.p95Cost)}</b><span>p95 cost</span></div>
                    </div>
                  </section>

                  <section className="panel-card" aria-label="Component risk">
                    <h3>Who falls, and how often</h3>
                    <p>Share of {result.input.runs} runs ending down.</p>
                    <div style={{ height: 8 }} />
                    {result.nodeRisks.map((risk) => (
                      <div className="risk-row" key={risk.nodeId}>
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
                      </div>
                    ))}
                  </section>

                  <section className="panel-card" aria-label="Recommendations">
                    <h3>Harden in this order</h3>
                    <p>Ranked by estimated resilience bought.</p>
                    <div style={{ height: 14 }} />
                    {result.recommendations.length === 0 && (
                      <p>No structural weaknesses found for this failure. Try breaking something else.</p>
                    )}
                    {result.recommendations.map((rec, i) => (
                      <article className={`rec ${rec.severity}`} key={rec.id}>
                        <span className="rec-index" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                        <span className="sev">{rec.severity}</span>
                        <h4>{rec.title}</h4>
                        <p>{rec.detail}</p>
                        <span className="gain">≈ +{rec.estimatedGain} resilience points</span>
                      </article>
                    ))}
                  </section>
                </>
              ) : (
                <section className="panel-card">
                  <h3>No cascade yet</h3>
                  <p>Pick the component you secretly worry about at 3 a.m. and run it.
                    The database is usually the honest answer.</p>
                </section>
              )}
            </>
          )}

          {tab === 'inspect' && (
            selected && active ? (
              <section className="panel-card">
                <h3>{selected.label}</h3>
                <p>{KIND_META[selected.kind].blurb}</p>
                <div style={{ height: 16 }} />
                <div className="dark-field">
                  <label htmlFor="node-label">Name</label>
                  <input id="node-label" value={selected.label} maxLength={60}
                    onChange={(e) => patchNode({ label: e.target.value })} />
                </div>
                <div className="dark-field">
                  <label htmlFor="node-kind">Kind</label>
                  <select id="node-kind" value={selected.kind}
                    onChange={(e) => patchNode({ kind: e.target.value as NodeKind })}>
                    {(Object.keys(KIND_META) as NodeKind[]).map((k) => (
                      <option key={k} value={k}>{KIND_META[k].label}</option>
                    ))}
                  </select>
                </div>
                <div className="two-col">
                  <div className="dark-field">
                    <label htmlFor="replicas">Replicas</label>
                    <input id="replicas" type="number" min={1} max={50} value={selected.replicas}
                      onChange={(e) => patchNode({ replicas: Math.max(1, Number(e.target.value) || 1) })} />
                  </div>
                  <div className="dark-field">
                    <label htmlFor="criticality">Criticality 1–5</label>
                    <input id="criticality" type="number" min={1} max={5} value={selected.criticality}
                      onChange={(e) => patchNode({ criticality: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })} />
                  </div>
                  <div className="dark-field">
                    <label htmlFor="capacity">Capacity / replica (rps)</label>
                    <input id="capacity" type="number" min={1} value={selected.capacity}
                      onChange={(e) => patchNode({ capacity: Math.max(1, Number(e.target.value) || 1) })} />
                  </div>
                  <div className="dark-field">
                    <label htmlFor="load">Baseline load (rps)</label>
                    <input id="load" type="number" min={0} value={selected.load}
                      onChange={(e) => patchNode({ load: Math.max(0, Number(e.target.value) || 0) })} />
                  </div>
                </div>
                <p>
                  Headroom: <strong style={{ color: 'var(--ws-text)' }}>
                    {Math.round((1 - selected.load / Math.max(1, selected.capacity * selected.replicas)) * 100)}%
                  </strong> spare capacity at baseline.
                </p>
                <div style={{ height: 18 }} />
                <h2>Dependencies</h2>
                {active.topology.edges.filter((e) => e.source === selected.id || e.target === selected.id).length === 0 && (
                  <p>No connections. Use Link dependency in the toolbar.</p>
                )}
                {active.topology.edges
                  .filter((e) => e.source === selected.id || e.target === selected.id)
                  .map((edge) => {
                    const other = active.topology.nodes.find((n) =>
                      n.id === (edge.source === selected.id ? edge.target : edge.source));
                    return (
                      <div key={edge.id} className="toggle-row">
                        <span>
                          {edge.source === selected.id ? 'depends on' : 'needed by'}{' '}
                          <strong>{other?.label}</strong>
                        </span>
                        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <span style={{ fontSize: 12, color: 'var(--ws-muted)' }}>{edge.sync ? 'sync' : 'async'}</span>
                          <button className={`switch ${edge.sync ? 'on' : ''}`} role="switch"
                            aria-checked={edge.sync} aria-label={`Synchronous connection with ${other?.label}`}
                            onClick={() => mutateTopology({
                              ...active.topology,
                              edges: active.topology.edges.map((e) =>
                                e.id === edge.id ? { ...e, sync: !e.sync } : e),
                            })} />
                          <button className="chip danger" aria-label={`Remove connection with ${other?.label}`}
                            onClick={() => mutateTopology({
                              ...active.topology,
                              edges: active.topology.edges.filter((e) => e.id !== edge.id),
                            })}>✕</button>
                        </span>
                      </div>
                    );
                  })}
                <div style={{ height: 18 }} />
                <button className="btn ghost small" style={{ color: 'var(--ws-danger-text)', borderColor: 'var(--danger)' }}
                  onClick={deleteSelected}>Remove component</button>
              </section>
            ) : (
              <section className="panel-card">
                <h3>Nothing selected</h3>
                <p>Click any component on the canvas to edit its replicas, capacity, load and
                  criticality, the four numbers the cascade actually respects.</p>
              </section>
            )
          )}

          {tab === 'history' && (
            <section className="panel-card">
              <h3>Simulation history</h3>
              <p>Every cascade you have run on this system. Click one to replay it.</p>
              {history.length === 0 && <p style={{ marginTop: 14 }}>No runs yet. The first one is the memorable one.</p>}
              {history.map((run) => (
                <button key={run.id} className="history-row"
                  onClick={() => { setResult(run.result); setWave(run.result.maxWave); setTab('simulate'); }}>
                  <span>
                    <b>{run.result.originLabel} fails</b>
                    <span className="when">
                      {new Date(run.createdAt).toLocaleString('en-IN')} · {run.result.input.runs} runs ·
                      blast {Math.round(run.result.expectedBlastRadius * 100)}%
                    </span>
                  </span>
                  <span className="score">{run.result.resilienceScore}</span>
                </button>
              ))}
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
        <span className="status-optional">{selected ? `Selected: ${selected.label}` : 'No selection'}</span>
        <span className="status-optional">Seed 42</span>
        <span className="status-hint">drag to arrange · click to inspect · Link dependency to connect</span>
      </footer>

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
