import { useState } from 'react';
import { Download } from 'lucide-react';
import { api, download } from '../lib/api';
import { fmt, unit, useApp, usePoll } from '../lib/app';
import type { Stats } from '../lib/types';
import { Gauge, LineGraph } from '../components/Chart';
import { Badge, Card, ErrorBox, RangePicker, Stat } from '../components/ui';
import { column, DevicePage, Freshness, useHistory, useLatest } from './common';

function View({ id }: { id: number }) {
  const p = useApp().me.preferences;
  const [range, setRange] = useState(p.default_range);
  const [err, setErr] = useState<Error>();
  const q = useLatest(id);
  const h = useHistory(id, range, 'temperature_c,pressure_hpa,baro_altitude_m');
  const s = usePoll(() => api.get<Stats>(`/telemetry/statistics?device_id=${id}&range=${range}&fields=temperature_c,pressure_hpa,baro_altitude_m`), [id, range], 60);
  const t = q.data?.telemetry;
  const metrics = [['temperature_c', 'Temperature', 'temp'], ['pressure_hpa', 'Pressure', 'pressure'], ['baro_altitude_m', 'Barometric altitude', 'alt']] as const;
  const [pu, pc] = unit('pressure', p);
  return (
    <>
      <Freshness q={q} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <RangePicker value={range} onChange={setRange} />
        <button className="btn" onClick={() => download(`/export/csv?device_id=${id}&range=${range}`).then(() => setErr(undefined), setErr)}><Download size={14} />CSV</button>
      </div>
      <ErrorBox error={err ?? h.error} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Atmospheric pressure"><Gauge value={t?.pressure_hpa == null ? null : pc(t.pressure_hpa)} min={pc(300)} max={pc(1100)} unit={pu} /></Card>
        <div className="grid content-start gap-3">
          <Stat label="Live temperature" value={fmt(t?.temperature_c, 'temp', p)} />
          <Stat label="Barometric altitude" value={fmt(t?.baro_altitude_m, 'alt', p)} hint={`Sea-level reference ${fmt(t?.sea_level_hpa, 'pressure', p)} (set in the transmitter's config.h)`} />
        </div>
        <Card title="Sensor health">
          <Badge tone={t?.bmp_ok == null ? 'muted' : t.bmp_ok ? 'ok' : 'bad'}>BMP280 {t?.bmp_ok == null ? 'unknown' : t.bmp_ok ? 'responding' : 'failed'}</Badge>
          <p className="mt-3 text-sm text-muted">Communication errors since boot: {t?.bmp_errors ?? '—'}</p>
          <p className="mt-2 text-sm text-muted">This sensor does not measure humidity.</p>
        </Card>
      </div>
      <Card title={`Minimum, average, maximum (${range}, ${s.data?.samples ?? 0} samples)`}>
        <div className="overflow-x-auto"><table className="data"><thead><tr><th>Measurement</th><th>Min</th><th>Average</th><th>Max</th></tr></thead><tbody>
          {metrics.map(([f, name, kind]) => { const v = s.data?.stats[f]; return <tr key={f}><td>{name}</td><td>{fmt(v?.min, kind, p)}</td><td>{fmt(v?.avg, kind, p)}</td><td>{fmt(v?.max, kind, p)}</td></tr>; })}
        </tbody></table></div>
      </Card>
      {metrics.map(([f, name, kind]) => (
        <Card key={f} title={name}><LineGraph zoom units={[unit(kind, p)[0]]} series={[{ name, data: column(h.data, f, unit(kind, p)[1]) }]} /></Card>
      ))}
    </>
  );
}
export default function Environment() { return <DevicePage title="Environment">{(id) => <View id={id} />}</DevicePage>; }
