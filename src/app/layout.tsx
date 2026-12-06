import type { Metadata, Viewport } from 'next';
import { getBranding } from '@/lib/branding';
import './globals.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();
  return {
    title: `${branding.company_name} — Water Plant Telemetry`,
    description: branding.tagline || 'Multi-site backup water plant monitoring dashboard',
    manifest: '/manifest.json',
    icons: { icon: '/icon.svg', apple: '/icon.svg' },
  };
}

export const viewport: Viewport = {
  themeColor: '#0284c7',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const branding = await getBranding();
  const accent = /^#[0-9a-f]{6}$/i.test(branding.accent_color || '')
    ? branding.accent_color
    : '#0284c7';

  return (
    <html lang="en">
      <body
        style={{ ['--brand-accent' as string]: accent }}
        className="min-h-screen bg-slate-50 text-slate-900 antialiased"
      >
        {children}
      </body>
    </html>
  );
}
