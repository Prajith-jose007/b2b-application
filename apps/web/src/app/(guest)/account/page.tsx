'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { Protected } from '@/components/protected';
import { useSession } from '@/components/session';
import { api } from '@/lib/client';
import Link from 'next/link';
export default function Account() {
  return (
    <Protected>
      <Profile />
    </Protected>
  );
}
function Profile() {
  const { user, refresh } = useSession(),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(false),
    [busy, setBusy] = useState(false),
    [identityBusy, setIdentityBusy] = useState(false),
    [identity, setIdentity] = useState<{ profilePhotoUrl: string | null; latestIdProof: { id: string; status: string; scanStatus: string; createdAt: string; originalName: string } | null } | null>(null);
  useEffect(() => {
    api<typeof identity>('/auth/me/identity').then(setIdentity).catch((e) => setError((e as Error).message));
  }, []);
  async function update(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
      });
      await refresh();
      setSuccess(true);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function updateIdProof(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIdentityBusy(true);
    try {
      const result = await api<NonNullable<typeof identity>['latestIdProof']>('/auth/me/id-proof', { method: 'POST', body: new FormData(e.currentTarget) });
      setIdentity((current) => ({ profilePhotoUrl: current?.profilePhotoUrl || user?.profilePhotoUrl || null, latestIdProof: result }));
      setError('');
    } catch (e) { setError((e as Error).message); }
    finally { setIdentityBusy(false); }
  }
  return (
    <div className="auth-page">
      <div className="eyebrow">YOUR CORNER OF ROAM</div>
      <h1>Make yourself at home.</h1>
      <p>{user?.email}</p>
      {identity?.profilePhotoUrl && <img className="account-profile-photo" src={identity.profilePhotoUrl} alt={`${user?.name || 'Your'} profile`} />}
      <form className="form-stack" onSubmit={update}>
        <label>
          Your name
          <input name="name" defaultValue={user?.name} minLength={2} maxLength={100} required />
        </label>
        <button className="button" disabled={busy}>
          Save profile
        </button>
        {success && <p className="notice">Your profile is up to date.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
      <section className="account-kyc-section">
        <h2>Identity verification</h2>
        {identity?.latestIdProof ? <p>Your ID proof: <strong>{identity.latestIdProof.status}</strong> · scan {identity.latestIdProof.scanStatus}</p> : <p>No ID proof is on file.</p>}
        <form className="form-stack" onSubmit={updateIdProof}>
          <label>
            Replace government ID proof
            <input name="idProof" type="file" accept="application/pdf,image/jpeg,image/png" required />
          </label>
          <small className="page-subtitle">PDF, JPEG or PNG, up to 10 MB. The document is private and available to authorized administrators for verification.</small>
          <button className="button secondary" disabled={identityBusy}>{identityBusy ? 'Uploading…' : 'Update ID proof'}</button>
        </form>
      </section>
      <Link href="/forgot-password" className="text-button">
        Reset your password →
      </Link>
      <br />
      <Link href="/support" className="text-button" style={{ marginTop: 20 }}>
        Get help with your account or a stay →
      </Link>
    </div>
  );
}
