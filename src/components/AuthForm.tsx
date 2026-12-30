'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Wordmark } from './Logo';
import ThemeToggle from './ThemeToggle';

export default function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(credentials?: { email: string; password: string }) {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/auth/${credentials ? 'login' : mode}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials ?? { name, email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error ?? 'Something went wrong. Try again.'); return; }
      window.location.href = '/app';
    } catch {
      setError('Could not reach the server. Is it still running?');
    } finally { setBusy(false); }
  }

  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <div className="auth-aside-top">
          <Link href="/" aria-label="Faultline home"><Wordmark /></Link>
          <ThemeToggle />
        </div>
        <div>
          <h2>Every system has a <em>fault line.</em></h2>
          <p>
            The only question is whether you find it in a simulation on a quiet afternoon,
            or in a postmortem at 3 a.m. with the whole company reading.
          </p>
        </div>
        <p className="mono" style={{ fontSize: 11, letterSpacing: '.2em', color: 'var(--muted-dark)' }}>
          SURVEY · SIMULATE · HARDEN
        </p>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <span className="eyebrow">{mode === 'login' ? 'Welcome back' : 'Begin the survey'}</span>
          <h1>{mode === 'login' ? 'Sign in to Faultline' : 'Create your account'}</h1>
          <p className="sub">
            {mode === 'login'
              ? 'Your topologies, cascades and fix lists are where you left them.'
              : 'A starter topology is waiting. Break it within the minute.'}
          </p>
          {error && <div className="form-error" role="alert">{error}</div>}
          <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            {mode === 'register' && (
              <div className="field">
                <label htmlFor="name">Your name</label>
                <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)}
                  placeholder="Aayan Faras" required />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" value={email}
                onChange={(e) => setEmail(e.target.value)} placeholder="you@company.dev" required />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input id="password" type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'} required />
            </div>
            <button className="btn signal" type="submit" disabled={busy}>
              {busy ? <span className="spinner" aria-label="Working" /> : mode === 'login' ? 'Open my workspace →' : 'Create account →'}
            </button>
          </form>
          <p className="auth-switch">
            {mode === 'login'
              ? <>New here? <Link href="/register">Create an account</Link></>
              : <>Already surveyed? <Link href="/login">Sign in</Link></>}
          </p>
          <div className="demo-box">
            <strong>Just looking?</strong> Use the seeded demo account with three surveyed systems.
            <div className="mono" style={{ marginTop: 8 }}>demo@faultline.dev<br />faultline-demo</div>
            <button className="btn ghost small" type="button" disabled={busy}
              onClick={() => void submit({ email: 'demo@faultline.dev', password: 'faultline-demo' })}>
              Enter the demo →
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
