'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
export function Announcements() {
  const [rows, setRows] = useState<{ slug: string; kind: string; title: string; body: string }[]>(
    [],
  );
  useEffect(() => {
    api<{ slug: string; kind: string; title: string; body: string }[]>('/content')
      .then((r) => setRows(r.filter((x) => x.kind === 'BANNER').slice(0, 2)))
      .catch(() => {});
  }, []);
  return rows.length ? (
    <div className="site-announcements">
      {rows.map((r) => (
        <aside key={r.slug}>
          <strong>{r.title}</strong>
          <span>{r.body}</span>
        </aside>
      ))}
    </div>
  ) : null;
}
