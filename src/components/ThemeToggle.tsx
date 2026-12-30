'use client';

import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export default function ThemeToggle() {
  // Seed from the pre-paint script's data-theme so the label is right on first
  // render instead of flipping after mount. Server renders 'light'; the
  // suppressHydrationWarning below covers the attribute difference.
  const [theme, setTheme] = useState<Theme>(() =>
    typeof document !== 'undefined' ? currentTheme() : 'light');

  useEffect(() => { setTheme(currentTheme()); }, []);

  // The command palette toggles the theme through this event so this
  // button's label and pressed state stay in sync.
  useEffect(() => {
    const onToggle = () => toggle();
    window.addEventListener('faultline:toggle-theme', onToggle);
    return () => window.removeEventListener('faultline:toggle-theme', onToggle);
  });

  function toggle() {
    const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    root.classList.add('theme-anim');
    root.dataset.theme = next;
    try { localStorage.setItem('faultline-theme', next); } catch { /* storage unavailable */ }
    setTheme(next);
    window.setTimeout(() => root.classList.remove('theme-anim'), 260);
  }

  const dark = theme === 'dark';
  return (
    <button type="button" className="theme-toggle" onClick={toggle}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={dark} suppressHydrationWarning title={dark ? 'Light mode' : 'Dark mode'}>
      <svg className="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 13.5A8.5 8.5 0 1 1 10.5 4a7 7 0 0 0 9.5 9.5Z" />
      </svg>
      <svg className="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2L19 19M19 5l-1.8 1.8M6.8 17.2L5 19" />
      </svg>
    </button>
  );
}
