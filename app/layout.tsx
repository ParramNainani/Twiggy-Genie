import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import './globals.css';

export const metadata: Metadata = {
  title: 'Twiggy Genie',
  description: 'Say what you feel like eating. Genie finds it, checks it against your diet and allergies, and orders it.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#143d2a' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
