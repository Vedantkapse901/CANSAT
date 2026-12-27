import { AlertTriangle, Inbox, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

export const Card = ({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`min-w-0 rounded-xl border border-line bg-panel p-4 ${className}`}>
    {(title || actions) && (
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-muted">{title}</h2>{actions}
      </header>
    )}
    {children}
  </section>
);

export type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'accent';
const tones: Record<Tone, string> = { ok: 'text-ok border-ok/40', warn: 'text-warn border-warn/40', bad: 'text-bad border-bad/40', muted: 'text-muted border-line', accent: 'text-accent border-accent/40' };
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>
    <span className="h-1.5 w-1.5 rounded-full bg-current" />{children}
  </span>
);

export const Stat = ({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) => (
  <div className="min-w-0 rounded-xl border border-line bg-panel p-4">
    <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
    <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone ? tones[tone].split(' ')[0] : ''}`}>{value}</p>
    {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
  </div>
);

export const Rows = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="divide-y divide-line text-sm">
    {items.map(([k, v]) => (
      <div key={k} className="flex justify-between gap-3 py-1.5"><dt className="text-muted">{k}</dt><dd className="text-right tabular-nums">{v}</dd></div>
    ))}
  </dl>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted"><Inbox size={28} aria-hidden />{children}</div>
);
export const ErrorBox = ({ error }: { error?: { message: string; code?: string } }) => error ? (
  <div role="alert" className="flex items-center gap-2 rounded-lg border border-bad/40 px-3 py-2 text-sm text-bad">
    {error.code === 'offline' ? <WifiOff size={16} /> : <AlertTriangle size={16} />}{error.message}
  </div>
) : null;
export const Skeleton = ({ className = 'h-28' }: { className?: string }) => <div className={`skeleton rounded-xl border border-line ${className}`} />;
export const Loading = () => <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Loading">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} />)}</div>;

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm"><span className="mb-1 block text-muted">{label}</span>{children}</label>
);

export const RangePicker = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <div className="flex flex-wrap gap-1" role="group" aria-label="Time range">
    {['15m', '1h', '24h', '7d', '30d'].map((r) => (
      <button key={r} type="button" aria-pressed={value === r} onClick={() => onChange(r)} className={`btn ${value === r ? 'btn-primary' : ''}`}>{r}</button>
    ))}
  </div>
);
