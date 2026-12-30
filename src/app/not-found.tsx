import Link from 'next/link';
import { Wordmark } from '@/components/Logo';
export default function NotFound() {
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div style={{ textAlign: 'center', maxWidth: 520 }}>
        <Wordmark />
        <h1 style={{ fontFamily: 'var(--serif)', fontSize: 64, fontWeight: 560, margin: '28px 0 10px', lineHeight: 1 }}>
          This fault line<br /><em style={{ color: 'var(--signal)' }}>goes nowhere.</em>
        </h1>
        <p style={{ color: 'var(--muted)', marginBottom: 28 }}>The page you asked for is not part of the topology. Everything else still is.</p>
        <Link className="btn signal" href="/">Back to solid ground</Link>
      </div>
    </main>
  );
}
