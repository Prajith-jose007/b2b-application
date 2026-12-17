'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { ControlHeading, ErrorNotice, SaveForm } from './control-ui';
export function AdminSecurity() {
  const [enabled, setEnabled] = useState(false),
    [remaining, setRemaining] = useState(0),
    [password, setPassword] = useState(''),
    [secret, setSecret] = useState(''),
    [code, setCode] = useState(''),
    [recovery, setRecovery] = useState<string[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ enabled: boolean; recoveryCodesRemaining: number }>('/auth/mfa')
      .then((d) => {
        setEnabled(d.enabled);
        setRemaining(d.recoveryCodesRemaining);
      })
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <ControlHeading
        title="Account security"
        description="Protect your administrator account with an authenticator app."
      />
      <ErrorNotice error={error} />
      <div className="panel">
        <h3>{enabled ? 'Two-step verification is enabled' : 'Set up two-step verification'}</h3>
        {enabled ? (
          <p>
            {remaining} unused recovery codes remain. Keep them somewhere secure. Each code can be
            used once.
          </p>
        ) : (
          <>
            <p className="page-subtitle">
              Use an app such as Apple Passwords, Google Authenticator or Microsoft Authenticator.
              Enrollment requires your current password and a valid app code.
            </p>
            {!secret ? (
              <SaveForm
                label="Start authenticator setup"
                busy={busy}
                error=""
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    const d = await api<{ secret: string }>('/auth/mfa/setup', {
                      method: 'POST',
                      body: JSON.stringify({ password }),
                    });
                    setPassword('');
                    setSecret(d.secret);
                    setError('');
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Current password
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
              </SaveForm>
            ) : (
              <SaveForm
                label="Enable two-step verification"
                busy={busy}
                error=""
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    const d = await api<{ recoveryCodes: string[] }>('/auth/mfa/confirm', {
                      method: 'POST',
                      body: JSON.stringify({ code }),
                    });
                    setRecovery(d.recoveryCodes);
                    setRemaining(d.recoveryCodes.length);
                    setEnabled(true);
                    setSecret('');
                    setCode('');
                    setError('');
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Authenticator setup key
                  <input aria-label="Authenticator setup key" readOnly value={secret} />
                </label>
                <p className="page-subtitle">
                  Add a time-based account named Roam in your authenticator using this key, then
                  enter the current six-digit code. Setup expires in 10 minutes.
                </p>
                <label>
                  Six-digit authenticator code
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>
              </SaveForm>
            )}
          </>
        )}
        {recovery.length > 0 && (
          <div className="notice">
            <strong>Save your recovery codes now</strong>
            <p>
              These codes are shown once. Store them outside this application. Other sessions were
              signed out.
            </p>
            <textarea
              aria-label="MFA recovery codes"
              readOnly
              rows={10}
              value={recovery.join('\n')}
            />
            <button className="text-button" onClick={() => setRecovery([])}>
              I saved my recovery codes
            </button>
          </div>
        )}
      </div>
    </>
  );
}
