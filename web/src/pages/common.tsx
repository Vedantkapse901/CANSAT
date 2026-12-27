import type { ReactNode } from 'react';
import { api } from '../lib/api';
import { time, useApp, usePoll } from '../lib/app';
import type { History, Latest } from '../lib/types';
import { Badge, Empty, ErrorBox, Loading } from '../components/ui';

export function useLatest(id: number) {
  const { me } = useApp();
  return usePoll(() => api.get<Latest>(`/telemetry/latest?device_id=${id}`), [id], me.preferences.refresh_seconds);
}
export function useHistory(id: number, range: string, fields: string, points = 300) {
  const { me } = useApp();
  // Long ranges change slowly, so poll them less often.
  const every = range === '15m' || range === '1h' ? Math.max(5, me.preferences.refresh_seconds) : 60;
  return usePoll(() => api.get<History>(`/telemetry/history?device_id=${id}&range=${range}&points=${points}&fields=${fields}`), [id, range, fields], every);
}
export const column = (h: History | undefined, field: string, conv: (v: number) => number = (v) => v): [string, number | null][] =>
  (h?.points ?? []).map((p) => [p.t, p[field] == null ? null : conv(p[field] as number)]);

/** Page frame for the selected transmitter: freshness, offline and simulated markers. */
export function DevicePage({ title, children }: { title: string; children: (id: number) => ReactNode }) {
  const { device } = useApp();
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{title}</h1>
      {device ? <div key={device.id} className="space-y-4">{children(device.id)}</div>
        : <Empty>No transmitter is available. An administrator can register one and assign it to you.</Empty>}
    </div>
  );
}

export function Freshness({ q }: { q: ReturnType<typeof useLatest> }) {
  const { me } = useApp();
  if (q.loading) return <Loading />;
  const d = q.data;
  return (
    <>
      <ErrorBox error={q.error} />
      {d && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted" role="status">
          <Badge tone={d.device.online ? 'ok' : 'bad'}>{d.device.online ? 'Online' : 'Offline'}</Badge>
          {d.telemetry && d.stale && <Badge tone="warn">Stale reading</Badge>}
          {d.device.is_demo && <Badge tone="accent">SIMULATED DATA</Badge>}
          <span>{d.telemetry ? `Measured ${time(d.telemetry.measured_at, me.preferences)}` : 'No telemetry received yet'}</span>
          <span className="ml-auto flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${q.error ? 'bg-bad' : 'bg-ok'}`} />
            Auto-refresh {me.preferences.refresh_seconds}s · updated {q.at ? time(q.at.toISOString(), me.preferences, true) : '—'}
          </span>
        </div>
      )}
    </>
  );
}
