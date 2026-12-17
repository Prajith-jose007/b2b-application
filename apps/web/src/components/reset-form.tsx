'use client';
import { useState, useEffect, type FormEvent } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';
export function ResetForm({ confirm = false }: { confirm?: boolean }) {
  const [token, setToken] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (confirm) setToken(new URLSearchParams(window.location.search).get('token') || '');
  }, [confirm]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const result = await api<{ message?: string }>(
        `/auth/password-reset/${confirm ? 'confirm' : 'request'}`,
        { method: 'POST', body: JSON.stringify(confirm ? { ...data, token } : data) },
      );
      setSuccess(
        confirm
          ? 'Your password has been updated. Sign in with your new password.'
          : result.message || 'Check your email for a reset link.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <div className="eyebrow">A FRESH START</div>
      <h1>{confirm ? 'A new key to your account.' : 'Let’s get you back home.'}</h1>
      <p>
        {confirm
          ? 'Choose a strong password with at least 12 characters.'
          : 'Enter the email address associated with your Roam account.'}
      </p>
      {success ? (
        <div className="success-box">
          <p>{success}</p>
          <Link href="/login" className="text-button">
            Back to sign in →
          </Link>
        </div>
      ) : (
        <form className="form-stack" onSubmit={submit}>
          {confirm ? (
            <label>
              New password
              <input
                name="password"
                type="password"
                minLength={12}
                maxLength={128}
                required
                autoComplete="new-password"
              />
            </label>
          ) : (
            <label>
              Email address
              <input name="email" type="email" required autoComplete="email" />
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="button" disabled={busy || (confirm && !token)}>
            {busy ? 'One moment…' : confirm ? 'Set new password' : 'Send reset link'}
          </button>
        </form>
      )}
    </div>
  );
}
