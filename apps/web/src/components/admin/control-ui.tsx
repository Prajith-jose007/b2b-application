'use client';
import { useEffect, useRef, type ReactNode, type FormEvent } from 'react';
import { X, Search, Plus, RefreshCw } from 'lucide-react';
export function ControlHeading({
  title,
  description,
  action,
  onAction,
}: {
  title: string;
  description: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="control-heading">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {action && (
        <button className="button" onClick={onAction}>
          <Plus size={16} />
          {action}
        </button>
      )}
    </div>
  );
}
export function ErrorNotice({ error }: { error: string }) {
  return error ? (
    <p className="notice error" role="alert">
      {error}
    </p>
  ) : null;
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="control-empty">{children}</div>;
}
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button,input,select,textarea')?.focus();
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') close.current();
      if (e.key === 'Tab') {
        const elements = Array.from(
          ref.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]',
          ) || [],
        ).filter((el) => el.getClientRects().length > 0);
        const first = elements[0],
          last = elements[elements.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    }
    document.addEventListener('keydown', key);
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = old;
      previous?.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop">
      <div
        ref={ref}
        className="modal control-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <button type="button" className="modal-close" aria-label="Close dialog" onClick={onClose}>
          <X />
        </button>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
export type Field = {
  key: string;
  label: string;
  type?: string;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  required?: boolean;
  help?: string;
};
export function Fields({
  fields,
  values,
  setValues,
}: {
  fields: Field[];
  values: Record<string, string>;
  setValues: (v: Record<string, string>) => void;
}) {
  return (
    <div className="form-grid">
      {fields.map((f) => (
        <label className={f.type === 'textarea' ? 'full' : ''} key={f.key}>
          {f.label}
          {f.options ? (
            <select
              aria-label={f.label}
              value={values[f.key] || ''}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            >
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : f.type === 'textarea' ? (
            <textarea
              aria-label={f.label}
              rows={4}
              required={f.required !== false}
              value={values[f.key] || ''}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          ) : (
            <input
              aria-label={f.label}
              type={f.type || 'text'}
              min={f.min}
              max={f.max}
              required={f.required !== false}
              value={values[f.key] || ''}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          )}
          {f.help && <small>{f.help}</small>}
        </label>
      ))}
    </div>
  );
}
export function SaveForm({
  children,
  onSubmit,
  busy,
  error,
  label = 'Save changes',
}: {
  children: ReactNode;
  onSubmit: (e: FormEvent) => void;
  busy: boolean;
  error: string;
  label?: string;
}) {
  return (
    <form className="form-stack" onSubmit={onSubmit}>
      {children}
      <ErrorNotice error={error} />
      <button className="button" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </form>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder = 'Search records',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="control-search">
      <Search size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function Refresh({ onClick }: { onClick: () => void }) {
  return (
    <button className="button secondary" onClick={onClick}>
      <RefreshCw size={15} />
      Refresh
    </button>
  );
}
export function Badge({ value }: { value: string }) {
  return <span className={`badge ${value.toLowerCase()}`}>{value.replaceAll('_', ' ')}</span>;
}
