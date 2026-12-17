'use client';
import Link from 'next/link';
import { Globe2, Menu, UserRound, X } from 'lucide-react';
import { useState } from 'react';
import { useSession } from './session';
import { useCurrency } from './currency';
export function Header() {
  const { user, logout } = useSession(),
    { currency, setCurrency } = useCurrency(),
    [open, setOpen] = useState(false);
  return (
    <header className="header">
      <Link href="/" className="brand" aria-label="Roam home">
        <img src="/brand/premium-check-in-gold-emblem.webp" alt="Premium Check-In" />
      </Link>
      <nav className="main-nav">
        <Link href="/" className="nav-active">
          Holiday homes
        </Link>
        <Link href="/wishlists">Saved homes</Link>
        <Link href="/trips">My bookings</Link>
      </nav>
      <div className="header-right">
        <label className="header-currency" aria-label="Region and display currency">
          <Globe2 className="globe" size={18} />
          <select aria-label="Region and display currency" value={currency} onChange={(e) => setCurrency(e.target.value as 'AED' | 'USD' | 'EUR' | 'GBP')}>
            <option value="AED">AED</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
            <option value="GBP">GBP</option>
          </select>
        </label>
        <div className="account-wrap">
          <button
            className="account-button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-label="Open account menu"
          >
            {open ? <X size={18} /> : <Menu size={18} />}
            <span className="avatar">{user ? user.name.charAt(0) : <UserRound size={17} />}</span>
          </button>
          {open && (
            <div className="account-menu" onClick={() => setOpen(false)}>
              {user ? (
                <>
                  <strong>{user.name}</strong>
                  <Link href="/account">Your profile</Link>
                  <Link href="/trips">My bookings</Link>
                  <Link href="/messages">Messages</Link>
                  {user.role === 'HOST' && <Link href="/host">Host workspace</Link>}
                  <Link href="/support">Help & support</Link>
                  {user.role === 'ADMIN' && <Link href="/admin">Admin dashboard</Link>}
                  <button onClick={() => void logout()}>Sign out</button>
                </>
              ) : (
                <>
                  <Link href="/guest/login">Guest sign in</Link>
                  <Link href="/guest/register">Create a guest account</Link>
                  <Link href="/admin/login">Admin sign in</Link>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
