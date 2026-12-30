import Link from 'next/link';
import DemoCascade from '@/components/DemoCascade';
import Reveal from '@/components/Reveal';
import { Wordmark } from '@/components/Logo';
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
          <a href="#model">The model</a>
          <a href="#templates">Templates</a>
        </nav>
        <div className="actions">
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
              cascade hundreds of times — through retries, saturated queues and single points of
              failure — and tells you what falls, what it costs, and which fix buys the most safety.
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
              ['02', 'Break one thing', 'Pick an origin and an intensity. The engine propagates failure backwards along dependency edges, wave by wave, shaped by coupling, headroom and redundancy — then repeats it hundreds of times with different luck.', 'Monte Carlo engine'],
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

        <section className="section" id="model" style={{ paddingTop: 0 }}>
          <div className="split">
            <Reveal>
              <span className="eyebrow">Under the surface</span>
              <h2 style={{ marginTop: 16 }}>A model an engineer<br />can <em>argue with.</em></h2>
              <p>
                No black box. Every probability in a cascade comes from quantities you set and can
                defend in a design review. Same seed, same result — reproducible in an interview,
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
        <span>FAULTLINE · SURVEYED, SIMULATED, HARDENED</span>
        <span>BUILT FOR ENGINEERS WHO READ POSTMORTEMS</span>
        <span>© 2026</span>
      </footer>
    </div>
  );
}
