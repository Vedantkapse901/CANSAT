import { useState } from 'react';
import { Download } from 'lucide-react';
import { api, download } from '../lib/api';
import { useApp, usePoll } from '../lib/app';
import type { History, Stats } from '../lib/types';
import { LineGraph } from '../components/Chart';
import { Card, Empty, ErrorBox, RangePicker } from '../components/ui';
import { column, DevicePage } from './common';

const SENSORS: Record<string, string> = {
  temperature_c: 'Temperature (°C)', pressure_hpa: 'Pressure (hPa)', baro_altitude_m: 'Baro altitude (m)',
  accel_magnitude: 'Acceleration (m/s²)', gyro_magnitude: 'Angular velocity (°/s)', accel_x: 'Accel X', accel_y: 'Accel Y', accel_z: 'Accel Z',
  gyro_x: 'Gyro X', gyro_y: 'Gyro Y', gyro_z: 'Gyro Z', roll_deg: 'Roll (°)', pitch_deg: 'Pitch (°)', mpu_temperature_c: 'MPU temp (°C)',
  gps_altitude_m: 'GPS altitude (m)', speed_kmh: 'Speed (km/h)', sats_used: 'Satellites', hdop: 'HDOP', rssi_dbm: 'RSSI (dBm)', snr_db: 'SNR (dB)',
};

function View({ id }: { id: number }) {
  const p = useApp().me.preferences;
  const [range, setRange] = useState(p.default_range);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [custom, setCustom] = useState('');
  const [picked, setPicked] = useState(['temperature_c', 'pressure_hpa']);
  const [combine, setCombine] = useState(false);
  const [err, setErr] = useState<Error>();
  const query = `device_id=${id}&${custom || `range=${range}`}`;
  const fields = picked.join(',');
  const h = usePoll(() => api.get<History>(`/telemetry/history?${query}&fields=${fields}&points=600`), [query, fields]);
  const s = usePoll(() => api.get<Stats>(`/telemetry/statistics?${query}&fields=${fields}`), [query, fields]);
  const toggle = (f: string) => setPicked((x) => x.includes(f) ? (x.length > 1 ? x.filter((y) => y !== f) : x) : [...x, f].slice(-6));
  return (
    <>
      <Card title="Selection">
        <div className="flex flex-wrap items-center gap-2">
          <RangePicker value={custom ? '' : range} onChange={(r) => { setRange(r); setCustom(''); }} />
          <input aria-label="From" type="datetime-local" className="input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input aria-label="To" type="datetime-local" className="input w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
          <button className="btn" disabled={!from || !to} onClick={() => setCustom(`from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`)}>Apply custom</button>
          <button className="btn" onClick={() => { void h.refresh(); void s.refresh(); }}>Refresh</button>
        </div>
        <fieldset className="mt-3 flex flex-wrap gap-2"><legend className="sr-only">Sensors (up to six)</legend>
          {Object.entries(SENSORS).map(([f, n]) => (
            <button key={f} type="button" aria-pressed={picked.includes(f)} onClick={() => toggle(f)} className={`btn ${picked.includes(f) ? 'btn-primary' : ''}`}>{n}</button>
          ))}
        </fieldset>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={combine} onChange={(e) => setCombine(e.target.checked)} />Overlay on one chart</label>
          <span className="ml-auto flex gap-2">
            {(['csv', 'excel', 'pdf'] as const).map((f) => (
              <button key={f} className="btn" onClick={() => download(`/export/${f}?${query}`).then(() => setErr(undefined), setErr)}><Download size={14} />{f.toUpperCase()}</button>
            ))}
          </span>
        </div>
      </Card>
      <ErrorBox error={err ?? h.error ?? s.error} />
      {h.data && !h.data.points.length && <Empty>No stored data in this range.</Empty>}
      {!!h.data?.points.length && (combine
        ? <Card><LineGraph zoom height={380} series={picked.map((f) => ({ name: SENSORS[f], data: column(h.data, f) }))} /></Card>
        : picked.map((f) => <Card key={f} title={SENSORS[f]}><LineGraph zoom series={[{ name: SENSORS[f], data: column(h.data, f) }]} /></Card>))}
      <Card title={`Statistics (${s.data?.samples ?? 0} stored samples, chart bucket ${h.data?.bucket_seconds ?? '—'} s)`}>
        <div className="overflow-x-auto"><table className="data"><thead><tr><th>Series</th><th>Min</th><th>Average</th><th>Max</th></tr></thead><tbody>
          {picked.map((f) => { const v = s.data?.stats[f]; return <tr key={f}><td>{SENSORS[f]}</td><td>{v?.min ?? '—'}</td><td>{v?.avg ?? '—'}</td><td>{v?.max ?? '—'}</td></tr>; })}
        </tbody></table></div>
      </Card>
    </>
  );
}
export default function Analytics() { return <DevicePage title="Historical analytics">{(id) => <View id={id} />}</DevicePage>; }
