'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import ThemeToggle from '@/components/ThemeToggle';

const LINKS = [
  { href: '/', label: 'Play' },
  { href: '/solve/3x3', label: 'Solve' },
  { href: '/learn', label: 'Search lab' },
];

export default function Header() {
  const pathname = usePathname();

  return (
    <header className="site-header">
      <div className="site-header-inner page-width">
        <Link href="/" className="brand">
          <Image src="/icon.svg" alt="" width={24} height={24} priority />
          Kubrick
        </Link>
        <nav className="site-nav" aria-label="Main navigation">
          {LINKS.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={
              (label === 'Solve' ? pathname.startsWith('/solve') : pathname === href) ? 'page' : undefined
            }>
              {label}
            </Link>
          ))}
        </nav>
        <ThemeToggle />
      </div>
    </header>
  );
}
