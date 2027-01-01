'use client';

import { useEffect } from 'react';

/**
 * Route error boundary. A render or data failure should never show the
 * default white client-side exception page: name the failure plainly,
 * offer a retry that re-renders the segment, and a way back home.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Faultline route error', error);
  }, [error]);

  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: '2rem',
        background: 'var(--paper, #f4efe6)',
        color: 'var(--ink, #1d1a16)',
      }}
    >
      <div style={{ maxWidth: '34rem' }}>
        <p
          style={{
            fontFamily: 'var(--font-mono, monospace)',
            fontSize: '0.75rem',
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: 'var(--vermilion, #c2410c)',
            margin: '0 0 0.75rem',
          }}
        >
          Faultline hit a fault
        </p>
        <h1
          style={{
            fontFamily: 'var(--font-display, Georgia, serif)',
            fontSize: '2rem',
            lineHeight: 1.15,
            margin: '0 0 0.75rem',
          }}
        >
          Something broke on this page.
        </h1>
        <p style={{ margin: '0 0 1.5rem', lineHeight: 1.6 }}>
          Your systems and runs are saved on the server, so nothing is lost.
          Try again, and if it keeps happening, note what you clicked just
          before it appeared.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={reset}>
            Try again
          </button>
          <a className="btn ghost" href="/app">
            Back to workspace
          </a>
          <a className="btn ghost" href="/">
            Home
          </a>
        </div>
        {error.message ? (
          <p
            style={{
              fontFamily: 'var(--font-mono, monospace)',
              fontSize: '0.8rem',
              marginTop: '1.5rem',
              opacity: 0.75,
              wordBreak: 'break-word',
            }}
          >
            {error.message}
          </p>
        ) : null}
        {error.digest ? (
          <p
            style={{
              fontFamily: 'var(--font-mono, monospace)',
              fontSize: '0.75rem',
              marginTop: '1.5rem',
              opacity: 0.65,
            }}
          >
            Reference {error.digest}
          </p>
        ) : null}
      </div>
    </main>
  );
}
