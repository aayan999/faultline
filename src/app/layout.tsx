import type { Metadata } from 'next';
import { Fraunces, Archivo, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

const serif = Fraunces({ subsets: ['latin'], variable: '--font-serif', axes: ['opsz'] });
const sans = Archivo({ subsets: ['latin'], variable: '--font-sans' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '600', '700'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: 'Faultline — see where your system breaks before production does',
  description: 'Model your architecture, knock out a component, and watch the failure cascade across hundreds of Monte Carlo runs. Resilience score, blast radius, cost and the fixes that matter.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${serif.variable} ${sans.variable} ${mono.variable}`}>{children}</body>
    </html>
  );
}
