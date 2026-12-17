'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { useSession } from '@/components/session';
import type { User } from '@rental/types';
import { Plus, X } from 'lucide-react';
type ManagedUser = User & { active: boolean; kycDocuments?: { id: string; originalName: string; status: string; scanStatus: string; createdAt: string; type: { name: string } }[] };
export function AdminUsers() {
  const { user: actor } = useSession(),
    [users, setUsers] = useState<ManagedUser[]>([]),
    [editing, setEditing] = useState<ManagedUser | null | undefined>(undefined),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [search, setSearch] = useState('');
  async function load() {
    try {
      setUsers(await api('/admin/users'));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function action(u: ManagedUser, kind: string) {
    if (
      !window.confirm(
        kind === 'revoke-sessions'
          ? `Sign ${u.name} out on all devices?`
          : `${u.active ? 'Suspend' : 'Activate'} ${u.name}?`,
      )
    )
      return;
    setBusy(true);
    try {
      await api(`/admin/users/${u.id}/${kind}`, {
        method: 'POST',
        ...(kind === 'status' ? { body: JSON.stringify({ active: !u.active }) } : {}),
      });
      await load();
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <h2 className="section-title">People behind the journeys.</h2>
        <button className="button" onClick={() => setEditing(null)}>
          <Plus size={16} />
          Create user
        </button>
      </div>
      <label className="field">
        Find a user
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name, email, or role"
        />
      </label>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Member</th>
              <th>Role</th>
              <th>ID verification</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users
              .filter((u) =>
                `${u.name} ${u.email} ${u.role}`.toLowerCase().includes(search.toLowerCase()),
              )
              .map((u) => (
                <tr key={u.id}>
                  <td>
                    <span className="admin-user-profile">
                      {u.profilePhotoUrl ? <img src={u.profilePhotoUrl} alt={`${u.name} profile`} /> : <span>{u.name.charAt(0).toUpperCase()}</span>}
                      <span>{u.name}<small>{u.email}</small></span>
                    </span>
                  </td>
                  <td>{u.role}</td>
                  <td>{u.role === 'GUEST' ? (u.kycDocuments?.length ? u.kycDocuments.map((doc) => <div key={doc.id}><span className="badge">{doc.status} · {doc.scanStatus}</span><a className="text-button" href={`/api/v1/admin/documents/${doc.id}/download`}>{doc.type.name} · {doc.originalName}</a></div>) : 'Not submitted') : '—'}</td>
                  <td>
                    <span className="badge">{u.active ? 'Active' : 'Suspended'}</span>
                  </td>
                  <td>
                    <div className="table-actions">
                      <button className="text-button" disabled={busy} onClick={() => setEditing(u)}>
                        Edit user
                      </button>
                      <button
                        className="text-button"
                        disabled={busy || actor?.id === u.id}
                        onClick={() => void action(u, 'status')}
                      >
                        {u.active ? 'Suspend' : 'Activate'}
                      </button>
                      <button
                        className="text-button"
                        disabled={busy || actor?.id === u.id}
                        onClick={() => void action(u, 'revoke-sessions')}
                      >
                        Revoke sessions
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {editing !== undefined && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Edit user' : 'Create user'}
        >
          <div className="modal">
            <button
              className="modal-close"
              onClick={() => setEditing(undefined)}
              aria-label="Close user editor"
            >
              <X size={18} />
            </button>
            <UserEditor
              initial={editing}
              isSelf={editing?.id === actor?.id}
              done={() => {
                setEditing(undefined);
                void load();
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
function UserEditor({
  initial,
  isSelf,
  done,
}: {
  initial: ManagedUser | null;
  isSelf: boolean;
  done: () => void;
}) {
  const [password, setPassword] = useState(''),
    [visible, setVisible] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    data.active = String(new FormData(e.currentTarget).get('active') === 'on');
    const body = { ...data, active: data.active === 'true' };
    setBusy(true);
    try {
      await api(initial ? `/admin/users/${initial.id}` : '/admin/users', {
        method: initial ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h2 className="page-title">{initial ? 'Edit user.' : 'Create an account.'}</h2>
      <form className="form-stack" onSubmit={submit}>
        <label>
          Full name
          <input name="name" defaultValue={initial?.name} required minLength={2} />
        </label>
        <label>
          Email address
          <input name="email" type="email" defaultValue={initial?.email} required />
        </label>
        <label>
          Account role{isSelf && <input type="hidden" name="role" value={initial?.role} />}
          <select
            aria-label="Account role"
            name="role"
            defaultValue={initial?.role || 'GUEST'}
            disabled={isSelf}
          >
            <option value="GUEST">Guest</option>
            <option value="HOST">Host</option>
            <option value="ADMIN">Administrator</option>
          </select>
        </label>
        <label className="checkbox-field">
          <input
            name="active"
            type="checkbox"
            defaultChecked={initial?.active ?? true}
            disabled={isSelf}
          />
          {isSelf && <input name="active" type="hidden" value="on" />}Active account
        </label>
        {!initial && (
          <>
            <label>
              Initial password
              <input
                name="password"
                type={visible ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
              />
            </label>
            <div className="trip-actions">
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  const values = new Uint8Array(18);
                  crypto.getRandomValues(values);
                  setPassword(
                    `Roam-${Array.from(values, (v) => v.toString(16).padStart(2, '0')).join('')}!`,
                  );
                  setVisible(true);
                }}
              >
                Generate password
              </button>
              <button type="button" className="text-button" onClick={() => setVisible(!visible)}>
                {visible ? 'Hide password' : 'Show password'}
              </button>
            </div>
            <p className="page-subtitle">
              Save the initial password before creating the account and share it securely. An
              invitation email is not sent automatically.
            </p>
          </>
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        <button className="button" disabled={busy}>
          {busy ? 'Saving…' : initial ? 'Save user' : 'Create account'}
        </button>
      </form>
    </>
  );
}
