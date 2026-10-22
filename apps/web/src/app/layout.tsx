import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { IBM_Plex_Sans_Condensed, Instrument_Serif, JetBrains_Mono } from 'next/font/google';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { DIRECTION_BOOT_SCRIPT, DirectionProvider } from '@/lib/direction';
import { LiveProvider } from '@/lib/live-store';
import './globals.css';

const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains', display: 'swap' });
const serif = Instrument_Serif({ subsets: ['latin'], weight: '400', style: ['normal', 'italic'], variable: '--font-instrument-serif', display: 'swap' });
const condensed = IBM_Plex_Sans_Condensed({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-plex-condensed', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Chaosmos — Mission Control', template: '%s · Chaosmos' },
  description: 'Private hybrid multi-agent command center: routing, approvals, cost provenance and agent health.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#0b1020', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-direction="aetherops" className={`${GeistSans.variable} ${mono.variable} ${serif.variable} ${condensed.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: DIRECTION_BOOT_SCRIPT }} />
      </head>
      <body>
        <DirectionProvider>
          <LiveProvider>
            <AppShell>{children}</AppShell>
          </LiveProvider>
        </DirectionProvider>
      </body>
    </html>
  );
}
