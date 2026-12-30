import type { Metadata } from 'next';
import { Fraunces, Archivo, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

const serif = Fraunces({ subsets: ['latin'], variable: '--font-serif', axes: ['opsz'] });
const sans = Archivo({ subsets: ['latin'], variable: '--font-sans' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '600', '700'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: 'Faultline: see where your system breaks before production does',
  description: 'Model your architecture, knock out a component, and watch the failure cascade across hundreds of Monte Carlo runs. Resilience score, blast radius, cost and the fixes that matter.',
};

const themeScript = `(function(){try{var t=localStorage.getItem('faultline-theme');`
  + `if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}`
  + `document.documentElement.dataset.theme=t;}catch(e){document.documentElement.dataset.theme='light';}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`}
      suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
