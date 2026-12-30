import Link from 'next/link';
import DemoCascade from '@/components/DemoCascade';
import Reveal from '@/components/Reveal';
import { Wordmark } from '@/components/Logo';
import ThemeToggle from '@/components/ThemeToggle';
import { TEMPLATES } from '@/lib/templates';

const MARQUEE = ['Cascade simulation', 'Blast radius', 'Monte Carlo', 'Single points of failure',
  'Resilience score', 'Retry storms', 'Headroom', 'Circuit breakers', 'Chaos, on paper first'];

function ContourArt() {
  const rings = [150, 128, 106, 84, 62, 42, 24];
  return (
    <svg className="contour-svg" viewBox="0 0 520 340" role="img"
      aria-label="Topographic contour rings around a single point of failure">
      {rings.map((r, i) => (
        <ellipse key={r} cx={260 + i * 7} cy={170 - i * 4} rx={r * 1.55} ry={r}
          fill="none" stroke={i === 3 ? '#e8490f' : '#7fa088'} strokeWidth={i === 3 ? 2.2 : 1.3}
          strokeDasharray={i % 2 ? '3 7' : undefined} opacity={0.45 + i * 0.08}>
          <animate attributeName="rx" values={`${r * 1.55};${r * 1.62};${r * 1.55}`}
            dur={`${5 + i}s`} repeatCount="indefinite" />
        </ellipse>
      ))}
      <path d="M292 36 L262 128 L296 168 L238 306" fill="none" stroke="#f3efe6"
        strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx="280" cy="150" r="7" fill="#e8490f" stroke="#f3efe6" strokeWidth="2.4" />
      <text x="300" y="146" fill="#f3efe6" fontSize="13" fontWeight="650" fontFamily="var(--sans)">Postgres primary</text>
      <text x="300" y="164" fill="#b9cdb4" fontSize="10" letterSpacing="2" fontFamily="var(--mono)">1 REPLICA · CRITICALITY 5</text>
      <text x="36" y="322" fill="#b9cdb4" fontSize="10" letterSpacing="2" fontFamily="var(--mono)">ELEVATION = BLAST RADIUS</text>
    </svg>
  );
}

export default function LandingPage() {
  return (
    <div className="landing">
      <header className="topbar">
        <Link href="/" aria-label="Faultline home"><Wordmark /></Link>
        <nav aria-label="Primary">
          <a href="#how">How it works</a>
          <a href="#product">Product</a>
          <a href="#model">The model</a>
          <a href="#templates">Templates</a>
        </nav>
        <div className="actions">
          <ThemeToggle />
          <Link className="btn ghost small" href="/login">Sign in</Link>
          <Link className="btn signal small" href="/register">Break something</Link>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">Failure-cascade simulation for real architectures</span>
            <h1>
              <span className="line"><span>See where</span></span>
              <span className="line"><span>it <em>breaks,</em></span></span>
              <span className="line"><span>before it does.</span></span>
            </h1>
            <p className="hero-sub">
              Draw the system you actually run. Knock out one component. Faultline replays the
              cascade hundreds of times, through retries, saturated queues and single points of
              failure, and tells you what falls, what it costs, and which fix buys the most safety.
            </p>
            <div className="hero-ctas">
              <Link className="btn signal" href="/register">Run your first cascade →</Link>
              <Link className="btn ghost" href="/login">Open the demo</Link>
            </div>
            <p className="hero-note">Demo account inside · no card · break something in the next two minutes</p>
            <div className="hero-facts">
              <div><b>500</b><span>Monte Carlo runs</span></div>
              <div><b>7</b><span>Component kinds</span></div>
              <div><b>0</b><span>Production incidents caused</span></div>
            </div>
          </div>
          <DemoCascade />
        </section>

        <div className="marquee" aria-hidden="true">
          <div className="marquee-track">
            {[...MARQUEE, ...MARQUEE].map((item, i) => <span key={i}>{item} ✕</span>)}
          </div>
        </div>

        <section className="section" id="how">
          <Reveal>
            <div className="section-head">
              <h2>Chaos engineering,<br />minus the <em>chaos.</em></h2>
              <p>
                Game days are expensive and production is unforgiving. Faultline gives you the
                argument before the incident: evidence, in numbers, about which component deserves
                your next engineering week.
              </p>
            </div>
          </Reveal>
          <div className="steps">
            {[
              ['01', 'Model the truth', 'Place services, databases, caches, queues and the third parties you depend on. Set replicas, capacity, baseline load and how much each one matters. Drag it until it looks like the whiteboard.', 'Topology editor'],
              ['02', 'Break one thing', 'Pick an origin and an intensity. The engine propagates failure backwards along dependency edges, wave by wave, shaped by coupling, headroom and redundancy, then repeats it hundreds of times with different luck.', 'Monte Carlo engine'],
              ['03', 'Harden what matters', 'Get a resilience score, expected and worst-case blast radius, the rupee cost of an hour down, and a ranked fix list: the replica, queue or circuit breaker that buys the most safety first.', 'Ranked recommendations'],
            ].map(([num, title, body, tag], i) => (
              <Reveal key={num} delay={i * 90}>
                <article className="step">
                  <span className="num">{num}</span>
                  <h3>{title}</h3>
                  <p>{body}</p>
                  <span className="tag">{tag}</span>
                </article>
              </Reveal>
            ))}
          </div>
        </section>


        <section className="section" id="product" style={{ paddingTop: 0 }}>
          <div className="product-split">
            <Reveal>
              <div className="product-copy">
                <span className="eyebrow">The instrument</span>
                <h2 style={{ marginTop: 16 }}>Built like a tool,<br />not a <em>pitch deck.</em></h2>
                <p>
                  This is the actual workspace, surveyed from the Commerce platform template after
                  its database failed. Every number on it came out of the engine, not a designer.
                </p>
                <ul className="feature-list">
                  <li><span className="fnum">01</span><span><b>Topology editor</b>
                    <span>Drag components, link dependencies, flip sync to async. Headroom and criticality stay visible on every node.</span></span></li>
                  <li><span className="fnum">02</span><span><b>Monte Carlo engine</b>
                    <span>Hundreds of seeded cascades per run, so one scary story becomes a failure frequency per component.</span></span></li>
                  <li><span className="fnum">03</span><span><b>Cascade replay</b>
                    <span>Scrub the median cascade wave by wave and read why each component fell, with the probability it had.</span></span></li>
                  <li><span className="fnum">04</span><span><b>Hardening list</b>
                    <span>Fixes ranked by resilience bought: the replica, queue or circuit breaker that earns its keep first.</span></span></li>
                </ul>
              </div>
            </Reveal>
            <Reveal delay={120}>
              <div className="pm-window" role="img"
                aria-label="Preview of the Faultline workspace: Commerce platform topology with Postgres primary down and a resilience score of 62">
                <div className="pm-chrome">
                  <span className="pm-dots" aria-hidden="true"><i /><i /><i /></span>
                  <span className="pm-title">Faultline / <b>Commerce platform</b></span>
                  <span className="pm-saved">● Saved</span>
                </div>
                <div className="pm-body">
                  <aside className="pm-side" aria-hidden="true">
                    <h4>Surveyed systems</h4>
                    <div className="pm-proj active"><b>Commerce platform</b><span>11 components · 12 deps</span></div>
                    <div className="pm-proj"><b>Realtime chat</b><span>9 components · 9 deps</span></div>
                    <div className="pm-proj"><b>Payments ledger</b><span>9 components · 9 deps</span></div>
                    <div className="pm-new"><i>+</i>New survey</div>
                  </aside>
                  <div className="pm-main" aria-hidden="true">
                    <h3>Commerce platform</h3>
                    <p>The classic revenue path with one very tired database.</p>
                    <div className="pm-toolbar">
                      <span>+ Service</span><span>+ Database</span><span>+ Cache</span><span>+ Queue</span>
                      <span className="on">Link dependency</span>
                      <span className="pm-hint">drag · click · link</span>
                    </div>
                    <div className="pm-canvas">
                      <svg className="pm-edges" viewBox="0 0 100 100" preserveAspectRatio="none">
                        {[
                          [22, 25, 31, 50], [45, 50, 55, 24], [45, 50, 55, 76],
                          [69, 24, 79, 50], [69, 76, 79, 50], [69, 24, 79, 84],
                        ].map(([x1, y1, x2, y2], i) => (
                          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2}
                            stroke={i >= 3 ? '#e8490f' : '#4b4b55'} strokeWidth="1.4"
                            strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
                        ))}
                      </svg>
                      {[
                        { kind: 'Client', crit: 'C5', label: 'Web storefront', meta: '×1 · 2100/4000 rps', spare: 48, left: '16%', top: '25%', state: '' },
                        { kind: 'Gateway', crit: 'C5', label: 'API gateway', meta: '×3 · 3400/7500 rps', spare: 55, left: '39%', top: '50%', state: '' },
                        { kind: 'Service', crit: 'C5', label: 'Checkout', meta: '×2 · 980/1400', spare: 30, left: '63%', top: '24%', state: 'degraded' },
                        { kind: 'Service', crit: 'C3', label: 'Catalog service', meta: '×3 · 1900/3600 rps', spare: 47, left: '63%', top: '76%', state: '' },
                        { kind: 'Database', crit: 'C5', label: 'Postgres', meta: '×1 · 1350/1600', spare: 16, left: '87%', top: '50%', state: 'down' },
                        { kind: 'External', crit: 'C5', label: 'Payments', meta: '×1 · 520/900', spare: 42, left: '87%', top: '86%', state: '' },
                      ].map((node) => (
                        <div key={node.label} className={`pm-node ${node.state}`}
                          style={{ left: node.left, top: node.top }}>
                          <span className="pm-kind">{node.kind}<b>{node.crit}</b></span>
                          <span className="pm-label">{node.label}</span>
                          <span className="pm-meta">{node.meta}
                            <span className="pm-bar"><i style={{ width: `${node.spare}%` }} /></span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <aside className="pm-panel" aria-hidden="true">
                    <div className="pm-tabs"><span className="on">Simulate</span><span>Inspect</span><span>History</span></div>
                    <div className="pm-score"><b>62</b><span>Resilience<br />score</span></div>
                    <p className="pm-origin"><b>Postgres primary</b> fails, 500 runs, seed 42.</p>
                    <div className="pm-metric"><span>Expected blast</span><b>33%</b></div>
                    <div className="pm-metric"><span>Worst case p95</span><b>61%</b></div>
                    <div className="pm-metric"><span>Expected cost</span><b>₹49,564</b></div>
                    <div className="pm-metric"><span>p95 cost</span><b>₹92,045</b></div>
                    <div className="pm-run">Run the cascade →</div>
                  </aside>
                </div>
                <div className="pm-status" aria-hidden="true">
                  <span>● Saved</span><span>11 components</span><span>12 dependencies</span>
                  <span>Selected: Postgres primary</span>
                  <span className="pm-hint">seed 42</span>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        <section className="section" id="model" style={{ paddingTop: 0 }}>
          <div className="split">
            <Reveal>
              <span className="eyebrow">Under the surface</span>
              <h2 style={{ marginTop: 16 }}>A model an engineer<br />can <em>argue with.</em></h2>
              <p>
                No black box. Every probability in a cascade comes from quantities you set and can
                defend in a design review. Same seed, same result, reproducible in an interview,
                a postmortem, or a planning meeting.
              </p>
              <ul className="checklist">
                <li><b>A</b><span><strong>Coupling is destiny.</strong> Synchronous calls propagate failure hard; a queue in between turns an outage into a delay.</span></li>
                <li><b>B</b><span><strong>Headroom is armour.</strong> A service at 95% of capacity has nothing left for retry storms. The model knows it.</span></li>
                <li><b>C</b><span><strong>Structure speaks.</strong> Articulation points and betweenness expose the components every path secretly runs through.</span></li>
                <li><b>D</b><span><strong>Luck is averaged out.</strong> Hundreds of seeded runs turn one scary story into a failure frequency per component.</span></li>
              </ul>
            </Reveal>
            <Reveal delay={120}>
              <figure className="contour-card">
                <span className="mono">Survey 04 · Commerce platform</span>
                <ContourArt />
                <figcaption>
                  Read your architecture like terrain. The contour rings are blast radius; the crack
                  is the dependency path failure actually travels. Flat ground is where you want to live.
                </figcaption>
              </figure>
            </Reveal>
          </div>
        </section>

        <section className="section" id="templates" style={{ paddingTop: 0 }}>
          <Reveal>
            <div className="section-head">
              <h2>Start from a system<br />that <em>resembles yours.</em></h2>
              <p>Four surveyed topologies with realistic loads and at least one uncomfortable truth each. Edit everything; the numbers are yours to challenge.</p>
            </div>
          </Reveal>
          <Reveal>
            <div className="templates">
              {TEMPLATES.map((t, i) => (
                <Link key={t.id} href="/register" className="template-cell">
                  <span className="idx">0{i + 1}</span>
                  <h3>{t.name}</h3>
                  <p>{t.description}</p>
                  <span className="meta">{t.topology.nodes.length} components · {t.topology.edges.length} dependencies →</span>
                </Link>
              ))}
            </div>
          </Reveal>
        </section>

        <section className="cta-band">
          <Reveal>
            <span className="eyebrow">The next incident is already scheduled</span>
            <h2 style={{ marginTop: 18 }}>Find the crack while it is still <em>a drawing.</em></h2>
            <p>
              Two minutes to model, one click to break, and a fix list ranked by safety bought.
              Your future on-call self sends thanks.
            </p>
            <div className="hero-ctas">
              <Link className="btn signal" href="/register">Create your first topology</Link>
              <Link className="btn ghost" href="/login">Use the demo account</Link>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-word" aria-hidden="true">FAULT<i>LINE</i></div>
        <div className="footer-row">
          <span>FAULTLINE · SURVEYED, SIMULATED, HARDENED</span>
          <span>BUILT FOR ENGINEERS WHO READ POSTMORTEMS</span>
          <span>© 2026</span>
        </div>
      </footer>
    </div>
  );
}
