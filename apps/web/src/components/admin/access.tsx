'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { ControlHeading, ErrorNotice, Empty, Modal, SaveForm } from './control-ui';
type Role = {
  id: string;
  name: string;
  permissions: string[];
  version: number;
  users: { id: string; name: string; email: string }[];
};
export function AdminAccess() {
  const [roles, setRoles] = useState<Role[]>([]),
    [permissions, setPermissions] = useState<string[]>([]),
    [admins, setAdmins] = useState<{ id: string; name: string; email: string }[]>([]),
    [editing, setEditing] = useState<Role | null | undefined>(),
    [name, setName] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [userId, setUserId] = useState(''),
    [roleId, setRoleId] = useState(''),
    [error, setError] = useState(''),
    [formError, setFormError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      const [r, u] = await Promise.all([
        api<{ roles: Role[]; permissions: string[] }>('/admin/roles'),
        api<{ id: string; name: string; email: string; role: string }[]>('/admin/users'),
      ]);
      setRoles(r.roles);
      setPermissions(
        r.permissions.filter((p) => !p.startsWith('access:') && !p.startsWith('integrations:')),
      );
      setAdmins(u.filter((x) => x.role === 'ADMIN'));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      <ControlHeading
        title="Access & permissions"
        description="Delegate operational access. Integration and security policy remain with Super Admins."
        action="Create admin role"
        onAction={() => {
          setEditing(null);
          setName('');
          setSelected([]);
          setFormError('');
        }}
      />
      <ErrorNotice error={error} />
      <div className="notice">
        <strong>Server-enforced permissions</strong>
        <p>
          Roles separate read and write access. Permission changes revoke affected sessions. Your
          own access and the last active Super Admin are protected.
        </p>
      </div>
      <div className="provider-grid">
        {roles.map((r) => (
          <article className="panel" key={r.id}>
            <h3>{r.name}</h3>
            <p>
              {r.permissions.length} permissions · {r.users.length} administrators
            </p>
            <div className="permission-tags">
              {r.permissions.map((p) => (
                <span key={p}>{p}</span>
              ))}
            </div>
            <button
              className="text-button"
              onClick={() => {
                setEditing(r);
                setName(r.name);
                setSelected(r.permissions);
                setFormError('');
              }}
            >
              Edit permissions
            </button>
          </article>
        ))}
      </div>
      {!roles.length && (
        <Empty>
          No delegated roles. Existing administrators retain Super Admin access until assigned a
          profile.
        </Empty>
      )}
      <div className="panel">
        <h3>Assign an administrator</h3>
        <form
          className="form-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              !window.confirm(
                'Change this administrator’s access and revoke their current sessions?',
              )
            )
              return;
            setBusy(true);
            try {
              await api('/admin/access/assign', {
                method: 'POST',
                body: JSON.stringify({ userId, roleId: roleId || null }),
              });
              await load();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="form-grid">
            <label>
              Administrator account
              <select required value={userId} onChange={(e) => setUserId(e.target.value)}>
                <option value="">Select administrator</option>
                {admins.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.email})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Access profile
              <select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                <option value="">Super Admin — full access</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="button" disabled={busy}>
            Assign access profile
          </button>
        </form>
      </div>
      {editing !== undefined && (
        <Modal
          title={editing ? 'Edit admin permissions' : 'Create admin role'}
          onClose={() => setEditing(undefined)}
        >
          <SaveForm
            busy={busy}
            error={formError}
            label="Save admin role"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await api(editing ? `/admin/roles/${editing.id}/permissions` : '/admin/roles', {
                  method: editing ? 'PUT' : 'POST',
                  body: JSON.stringify({
                    ...(editing ? { version: editing.version } : { name }),
                    permissions: selected,
                  }),
                });
                setEditing(undefined);
                await load();
              } catch (e) {
                setFormError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Role name
              <input
                required
                minLength={3}
                disabled={!!editing}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="permission-matrix">
              <div>Control domain</div>
              <div>Read</div>
              <div>Write</div>
              {[...new Set(permissions.map((p) => p.split(':')[0]))].map((domain) => (
                <div className="permission-row" key={domain}>
                  <strong>{domain}</strong>
                  {['read', 'write'].map((mode) => (
                    <label key={mode}>
                      <input
                        aria-label={`${domain} ${mode}`}
                        type="checkbox"
                        checked={selected.includes(`${domain}:${mode}`)}
                        onChange={(e) => {
                          const p = `${domain}:${mode}`;
                          setSelected(
                            e.target.checked ? [...selected, p] : selected.filter((x) => x !== p),
                          );
                        }}
                      />
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </SaveForm>
        </Modal>
      )}
    </>
  );
}
