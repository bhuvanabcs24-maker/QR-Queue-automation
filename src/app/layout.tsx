import type { Metadata, Viewport } from 'next';
import './globals.css';
import Link from 'next/link';
import { Activity } from 'lucide-react';
import HeaderNav from '@/components/HeaderNav';
import PwaRegister from '@/components/PwaRegister';

export const metadata: Metadata = {
  title: 'QWait Estimator - Realtime Queue Wait Times',
  description: 'Know your queue wait time and check in instantly. Works at clinic sites via QR scanner + GPS geofencing.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'QWait',
  },
  icons: {
    icon: '/icons/icon-192.png',
    apple: '/icons/icon-192.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#f4f7f6',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body>
        <PwaRegister />
        <a className="skip-link" href="#main">Skip to content</a>
        <header className="masthead"><div className="mast-inner">
          <Link href="/" className="wordmark"><span><Activity size={22} /></span>QWait</Link>
          <HeaderNav />
        </div></header>
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
