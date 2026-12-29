import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import ServiceWorkerRegistration from '@/components/ServiceWorkerRegistration';
import './globals.css';

export const metadata: Metadata = {
  title: "Kubrick — Rubik's Cube Solver",
  description: "Solve any Rubik's Cube in milliseconds, right in your browser.",
  icons: { icon: { url: '/icon.svg', type: 'image/svg+xml', sizes: 'any' }, apple: '/icon-192.png' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f3f6fb' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1628' },
  ],
};

const mono = localFont({ src: './fonts/GeistMonoVF.woff', weight: '100 900', variable: '--font-mono' });
const sans = localFont({ src: './fonts/GeistVF.woff', weight: '100 900', variable: '--font-sans' });

// Runs before first paint so a dark-mode visitor never sees a light flash.
// A saved choice wins; otherwise follow the OS. Kept in sync with ThemeToggle.
const THEME_SCRIPT = `try{var t=localStorage.getItem('theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script edits <html>'s class before React hydrates.
    <html lang="en" suppressHydrationWarning className={`${mono.variable} ${sans.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="antialiased min-h-screen">
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
