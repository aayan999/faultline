'use client';

import { useEffect, useState } from 'react';

/**
 * Signature interaction #1: a living cascade on the landing page.
 * A database dies, and the failure walks backwards through its dependents
 * wave by wave, exactly the way the real engine propagates it.
 */
const NODES = [
  { id: 'web', label: 'Storefront', x: 70, y: 78, wave: 4 },
  { id: 'mobile', label: 'Mobile', x: 70, y: 238, wave: 4 },
  { id: 'gw', label: 'Gateway', x: 232, y: 158, wave: 3 },
  { id: 'catalog', label: 'Catalog', x: 392, y: 62, wave: 2 },
  { id: 'checkout', label: 'Checkout', x: 392, y: 158, wave: 1 },
  { id: 'orders', label: 'Orders', x: 392, y: 254, wave: 2 },
  { id: 'db', label: 'Postgres', x: 548, y: 158, wave: 0 },
  { id: 'pay', label: 'Payments', x: 548, y: 52, wave: 99 },
  { id: 'queue', label: 'Queue', x: 548, y: 264, wave: 99 },
];
const EDGES: [string, string][] = [
  ['web', 'gw'], ['mobile', 'gw'], ['gw', 'catalog'], ['gw', 'checkout'],
  ['gw', 'orders'], ['catalog', 'db'], ['checkout', 'db'], ['orders', 'db'],
  ['checkout', 'pay'], ['orders', 'queue'],
];
const SCORES = [100, 86, 74, 66, 62];
const CAPTIONS = [
  'Everything is green. It always is, right before.',
  'The primary database is gone. Checkout notices first.',
  'Retries pile onto Catalog and Orders. Headroom runs out.',
  'The gateway saturates. Healthy services stop mattering.',
  'One component. Sixty-two points of resilience left.',
];

export default function DemoCascade() {
  const [wave, setWave] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setWave(4); return; }
    const id = setInterval(() => setWave((w) => (w >= 6 ? 0 : w + 1)), 1250);
    return () => clearInterval(id);
  }, []);
  const shown = Math.min(wave, 4);
  const byId = new Map(NODES.map((n) => [n.id, n]));

  return (
    <div className="demo-panel" aria-label="Animated demonstration of a failure cascade">
      <div className="demo-head">
        <span className="mono">Commerce platform · live cascade</span>
        <span className="mono live">Wave {shown} / 4</span>
      </div>
      <svg className="demo-svg" viewBox="0 0 640 330" role="img"
        aria-label={`Cascade at wave ${shown}: ${CAPTIONS[shown]}`}>
        {EDGES.map(([a, b]) => {
          const A = byId.get(a)!; const B = byId.get(b)!;
          const hurt = B.wave <= shown && A.wave <= shown + 1 && shown > 0;
          return (
            <line key={`${a}-${b}`} x1={A.x + 56} y1={A.y} x2={B.x - 56} y2={B.y}
              stroke={hurt ? '#e8490f' : '#4b4b55'} strokeWidth={hurt ? 2.2 : 1.4}
              strokeDasharray="4 6" style={{ transition: 'stroke .5s' }}>
              <animate attributeName="stroke-dashoffset" from="20" to="0" dur="1.2s" repeatCount="indefinite" />
            </line>
          );
        })}
        {NODES.map((node) => {
          const down = node.wave <= shown && shown > 0 || (node.wave === 0 && shown >= 0 && wave > 0);
          const isOrigin = node.id === 'db';
          const state = wave === 0 ? 'healthy' : down ? 'down' : 'healthy';
          return (
            <g key={node.id} transform={`translate(${node.x - 56}, ${node.y - 25})`}>
              <rect width="112" height="50" rx="8"
                fill={state === 'down' ? '#2a1712' : '#1c1c21'}
                stroke={state === 'down' ? '#e8490f' : '#33333b'} strokeWidth={isOrigin && wave > 0 ? 2.2 : 1.2}
                style={{ transition: 'fill .5s, stroke .5s' }} />
              {state === 'down' && (
                <circle cx="56" cy="25" r="30" fill="none" stroke="#e8490f" strokeWidth="1.4" opacity="0.7">
                  <animate attributeName="r" values="26;58" dur="1.6s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.7;0" dur="1.6s" repeatCount="indefinite" />
                </circle>
              )}
              <text x="56" y="23" textAnchor="middle" fontSize="13" fontWeight="650"
                fill={state === 'down' ? '#ffb59d' : '#ece9e2'} fontFamily="var(--sans)">{node.label}</text>
              <text x="56" y="39" textAnchor="middle" fontSize="8" letterSpacing="1.2"
                fill={state === 'down' ? '#ff8a6b' : '#9a978c'} fontFamily="var(--mono)">
                {state === 'down' ? (isOrigin ? 'ORIGIN · DOWN' : 'DOWN') : 'HEALTHY'}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="demo-foot">
        <div className="demo-score">
          <b>{wave === 0 ? 100 : SCORES[shown]}</b>
          <span>Resilience score</span>
        </div>
        <p className="demo-caption" aria-live="polite">
          <strong>{wave === 0 ? 't = 0.' : `Wave ${shown}.`}</strong> {CAPTIONS[wave === 0 ? 0 : shown]}
        </p>
      </div>
      <div className="demo-meta">
        <span>Seed <b>42</b> · <b>500</b> runs · median cascade</span>
        <span>Origin: <b>Postgres primary</b></span>
      </div>
    </div>
  );
}
