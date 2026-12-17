'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowUpRight } from 'lucide-react';
import { api } from '@/lib/client';
import { useSession } from './session';
export function AuthForm({ register = false, guest = false, admin = false }: { register?: boolean; guest?: boolean; admin?: boolean }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [nextPath, setNextPath] = useState(''),
    { refresh } = useSession(),
    router = useRouter();
  useEffect(() => {
    setNextPath(new URLSearchParams(window.location.search).get('next') || '');
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(e.currentTarget);
    try {
      await api(admin
        ? '/auth/admin/login'
        : guest
        ? `/auth/guest/${register ? 'register' : 'login'}`
        : `/auth/${register ? 'register' : 'login'}`, {
        method: 'POST',
        body: register ? data : JSON.stringify(Object.fromEntries(data)),
      });
      await refresh();
      const next = new URLSearchParams(window.location.search).get('next');
      router.push(next?.startsWith('/') && !next.startsWith('//') ? next : admin ? '/admin' : '/');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <div className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</div>
      <h1>{admin ? 'Administrator sign in.' : guest ? (register ? 'Create your guest account.' : 'Welcome back, guest.') : (register ? 'A world of possibilities.' : 'Good to see you again.')}</h1>
      <p>
        {admin
          ? 'Sign in to manage reservations and marketplace operations.'
          : guest
          ? register
            ? 'Create a guest account to save stays, check availability, and manage your bookings.'
            : 'Sign in to view your saved stays and manage your bookings.'
          : register
            ? 'Create an account to save your favorite places and plan your next escape.'
            : 'Sign in to pick up where your wanderlust left off.'}
      </p>
      <form className="form-stack" onSubmit={submit}>
        {register && (
          <label>
            Your name
            <input name="name" autoComplete="name" required minLength={2} maxLength={100} />
          </label>
        )}
        {register && <>
          <label>
            Profile photo <span aria-hidden="true">*</span>
            <input name="profilePhoto" type="file" accept="image/jpeg,image/png,image/webp,image/avif" required />
            <small className="page-subtitle">JPEG, PNG, WebP or AVIF, up to 10 MB.</small>
          </label>
          <label>
            Government ID proof <span aria-hidden="true">*</span>
            <input name="idProof" type="file" accept="application/pdf,image/jpeg,image/png" required />
            <small className="page-subtitle">Upload a clear passport or national ID image/PDF, up to 10 MB. Only authorized administrators can access this document.</small>
          </label>
        </>}
        <label>
          Email address
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            required
            minLength={register ? 12 : 1}
            maxLength={128}
          />
          {register && <small className="page-subtitle">At least 12 characters.</small>}
        </label>
        {!register && (
          <label>
            Authenticator or recovery code (if enabled)
            <input name="code" autoComplete="one-time-code" maxLength={100} />
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="button" disabled={busy}>
          {busy ? 'One moment…' : register ? 'Create your account' : 'Sign in'}{' '}
          <ArrowUpRight size={16} />
        </button>
      </form>
      {!register && (
        <div style={{ marginBottom: 20, textAlign: 'center' }}>
          <Link href="/forgot-password" className="text-button">
            Forgot your password?
          </Link>
        </div>
      )}
      {!admin && <div className="auth-switch">
        {register ? 'Already have an account?' : 'New around here?'}{' '}
        <Link href={`${register ? (guest ? '/guest/login' : '/login') : guest ? '/guest/register' : '/register'}${nextPath ? `?next=${encodeURIComponent(nextPath)}` : ''}`}>{register ? 'Sign in' : 'Join Roam'}</Link>
      </div>}
    </div>
  );
}
