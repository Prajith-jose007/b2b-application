'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { useSession } from './session';
export function Protected({ children, role }: { children: ReactNode; role?: string }) {
  const { user, loading } = useSession();
  if (loading) return <div className="loading-line">Finding your place…</div>;
  if (!user)
    return (
      <div className="page-container empty-state">
        <h1 className="page-title">Make yourself at home.</h1>
        <p>Sign in to access your account.</p>
        <Link href={role === 'ADMIN' ? '/admin/login' : '/login'} className="button">
          {role === 'ADMIN' ? 'Administrator sign in' : 'Sign in'}
        </Link>
      </div>
    );
  if (role && user.role !== role)
    return (
      <div className="page-container empty-state">
        <h1 className="page-title">This space is restricted.</h1>
        <p>Your account doesn&apos;t have access to this workspace.</p>
      </div>
    );
  return <>{children}</>;
}
