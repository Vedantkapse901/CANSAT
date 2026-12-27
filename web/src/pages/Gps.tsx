import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { fmt, time, useApp, usePoll } from '../lib/app';
import type { Route } from '../lib/types';
import { MapView } from '../components/MapView';
import { Badge, Card, ErrorBox, RangePicker, Rows } from '../components/ui';
import { DevicePage, Freshness, useLatest } from './common';

const FIX_TYPE: Record<number, string> = { 1: 'No fix', 2: '2D', 3: '3D' };

function View({ id }: { id: number }) {
  const p = useApp().me.preferences;
  const [range, setRange] = useState(p.default_range);
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [applied, setApplied] = useState('');
  const q = useLatest(id);
  const query = applied || `range=${range}`;
  const route = usePoll(() => api.get<Route>(`/devices/${id}/gps/history?${query}`), [id, query], applied ? undefined : 15);
  const line = useMemo(() => (route.data?.points ?? []).map((x) => [x.latitude, x.longitude] as [number, number]), [route.data]);
  const t = q.data?.telemetry;
  const last = q.data?.device.last_valid_location;
  const current = !!(t?.gps_fix && t.latitude != null && !q.data?.stale);
  const pos: [number, number] | null = current ? [t!.latitude!, t!.longitude!] : last ? [last.latitude, last.longitude] : null;
  const zone = (iso: string | null | undefined, tz: string) => time(iso, { ...p, timezone: tz });
  return (
    <>
      <Freshness q={q} />
      <div className="flex flex-wrap items-center gap-2">
        <RangePicker value={applied ? '' : range} onChange={(r) => { setRange(r); setApplied(''); }} />
        <input aria-label="Route from" type="datetime-local" className="input w-auto" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
        <input aria-label="Route to" type="datetime-local" className="input w-auto" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
        <button className="btn" disabled={!custom.from || !custom.to} onClick={() => setApplied(`from=${new Date(custom.from).toISOString()}&to=${new Date(custom.to).toISOString()}`)}>Apply</button>
      </div>
      <ErrorBox error={route.error} />
      <Card title="Map and route" actions={
        <div className="flex items-center gap-2">
          {t && (t.gps_comm_ok === false ? <Badge tone="bad">GPS not communicating</Badge> : current ? <Badge tone="ok">Live fix</Badge> : <Badge tone="warn">{t.gps_fix ? 'Position is stale' : 'No fix'}</Badge>)}
          {pos && <a className="btn" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps?q=${pos[0]},${pos[1]}`}><ExternalLink size={14} />Google Maps</a>}
        </div>}>
        <MapView position={pos} stale={!current} route={line} height={440} />
      </Card>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Current reading">
          <Rows items={[
            ['Latitude', t?.latitude?.toFixed(6) ?? '—'], ['Longitude', t?.longitude?.toFixed(6) ?? '—'],
            ['GPS altitude', fmt(t?.gps_altitude_m, 'alt', p)], ['Ground speed', fmt(t?.speed_kmh, 'speed', p)],
            ['Course over ground', fmt(t?.course_deg, 'deg', p)],
            ['UTC', zone(t?.gps_utc, 'UTC')], ['IST', zone(t?.gps_utc, 'Asia/Kolkata')],
            ['Age of position', t?.gps_age_ms == null ? '—' : `${(t.gps_age_ms / 1000).toFixed(1)} s`]]} />
        </Card>
        <Card title="Signal quality">
          <Rows items={[
            ['Satellites used', t?.sats_used ?? '—'], ['Satellites in view', t?.sats_in_view ?? '—'],
            ['Fix quality (GGA)', t?.fix_quality ?? '—'], ['Fix type', t?.fix_type == null ? '—' : FIX_TYPE[t.fix_type] ?? t.fix_type],
            ['HDOP', t?.hdop ?? '—'], ['Time to first fix', t?.gps_ttff_s == null ? '—' : `${t.gps_ttff_s} s`], ['Fix lost count', t?.gps_fix_lost ?? '—']]} />
        </Card>
        <Card title="Route and last valid fix">
          <Rows items={[
            ['Distance travelled', fmt(route.data?.distance_m, 'dist', p)], ['Route points', route.data?.total_points ?? '—'],
            ['Route start', time(route.data?.points[0]?.at, p)], ['Route end', time(route.data?.points.at(-1)?.at, p)],
            ['Last valid latitude', last?.latitude.toFixed(6) ?? '—'], ['Last valid longitude', last?.longitude.toFixed(6) ?? '—'],
            ['Last valid at', time(last?.at, p)]]} />
        </Card>
      </div>
    </>
  );
}
export default function Gps() { return <DevicePage title="GPS tracking">{(id) => <View id={id} />}</DevicePage>; }
