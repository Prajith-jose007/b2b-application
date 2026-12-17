import type { Metadata } from 'next';
import { SessionProvider } from '@/components/session';
import { SiteChrome, SiteFooter } from '@/components/site-chrome';
import { CurrencyProvider } from '@/components/currency';
import './globals.css';
export const metadata: Metadata = {
  title: { default: 'Premium Check-In — Holiday homes for your next escape', template: '%s | Premium Check-In' },
  description:
    'Find a holiday home with room to relax, reconnect, and enjoy time away. Search homes by destination, dates, and guests.',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body suppressHydrationWarning>
        <CurrencyProvider>
          <SessionProvider>
            <a href="#main" className="skip-link">
              Skip to content
            </a>
            <SiteChrome />
            <main id="main">{children}</main>
            <SiteFooter />
          </SessionProvider>
        </CurrencyProvider>
      </body>
    </html>
  );
}
