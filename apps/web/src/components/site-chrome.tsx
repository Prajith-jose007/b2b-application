'use client';

import { usePathname } from 'next/navigation';
import { Header } from '@/components/header';
import { Footer } from '@/components/footer';

export function SiteChrome() {
  const pathname = usePathname();

  // The admin workspace provides its own host navigation and account menu.
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return null;

  return <Header />;
}

export function SiteFooter() {
  const pathname = usePathname();

  // Keep the public footer out of the standalone admin workspace.
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return null;

  return <Footer />;
}
