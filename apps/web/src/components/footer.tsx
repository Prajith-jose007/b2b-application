'use client';
import Link from 'next/link';
import { useCurrency } from './currency';
export function Footer() {
  const { currency, setCurrency, rateDate, rateSource } = useCurrency();
  return (
    <footer>
      <div className="footer-main">
        <div>
          <Link href="/" className="brand">
            <strong>Premium Check-In</strong>
          </Link>
          <p>
            Somewhere worth going.
            <br />
            Something worth remembering.
          </p>
        </div>
        <div>
          <b>Find your way</b>
          <Link href="/">Find holiday homes</Link>
          <Link href="/wishlists">Saved homes</Link>
          <Link href="/trips">My bookings</Link>
        </div>
        <div>
          <b>Your account</b>
          <Link href="/account">Your account</Link>
          <Link href="/messages">Messages</Link>
          <Link href="/admin/login">Admin sign in</Link>
        </div>
        <div className="footer-note">
          Exceptional stays.
          <br />
          <em>Trusted hospitality.</em>
          <span>A warm welcome every time.</span>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Premium Check-In. Made for the way you wander.</span>
        <label className="currency-setting">
          Region / currency
          <select aria-label="Display currency by region" value={currency} onChange={(e) => setCurrency(e.target.value as 'AED' | 'USD' | 'EUR' | 'GBP')}>
            <option value="AED">United Arab Emirates · AED</option>
            <option value="USD">United States · USD</option>
            <option value="EUR">Europe · EUR</option>
            <option value="GBP">United Kingdom · GBP</option>
          </select>
          {rateDate && (
            <small>
              {rateSource === 'live' ? 'Latest reference rates' : rateSource === 'cached' ? 'Cached rates' : 'Offline reference rates'} · {rateDate}
            </small>
          )}
        </label>
      </div>
    </footer>
  );
}
