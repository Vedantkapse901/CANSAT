import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { fmt, time, unit, useApp, usePoll } from '../lib/app';
import type { Alert } from '../lib/types';
import { LineGraph } from '../components/Chart';
import { MapView } from '../components/MapView';
import { Badge, Card, Empty, Stat } from '../components/ui';
import { column, DevicePage, Freshness, useHistory, useLatest } from './common';

export const severityTone = { info: 'accent', warning: 'warn', critical: 'bad' } as const;

function View({ id }: { id: number }) {
  const { me, devices } = useApp();
  const p = me.preferences;
  const q = useLatest(id);
  const h = useHistory(id, '15m', 'temperature_c,pressure_hpa,accel_magnitude,rssi_dbm', 120);
  const alerts = usePoll(() => api.page<Alert[]>('/alerts?per_page=5'), [], 15);
  const d = q.data?.device;
  const t = q.data?.telemetry;
  const tx = devices.filter((x) => x.type === 'transmitter');
  const online = tx.filter((x) => x.online).length;
  const fix = d?.last_valid_location;
  const current = t?.gps_fix && t.latitude != null && t.longitude != null;
  const health = (ok: boolean | null | undefined, name: string) =>
    <Badge tone={ok == null ? 'muted' : ok ? 'ok' : 'bad'}>{name} {ok == null ? 'unknown' : ok ? 'OK' : 'failed'}</Badge>;
  return (
    <>
      <Freshness q={q} />
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Active devices" value={tx.length} hint={`${online} online · ${tx.length - online} offline`} />
            <Stat label="Temperature" value={fmt(t?.temperature_c, 'temp', p)} />
            <Stat label="Pressure" value={fmt(t?.pressure_hpa, 'pressure', p)} />
            <Stat label="Baro altitude" value={fmt(t?.baro_altitude_m, 'alt', p)} />
            <Stat label="GPS altitude" value={fmt(t?.gps_altitude_m, 'alt', p)} />
            <Stat label="GPS speed" value={fmt(t?.speed_kmh, 'speed', p)} />
            <Stat label="Acceleration" value={fmt(t?.accel_magnitude, 'accel', p)} hint={t?.motion_status ?? undefined} />
            <Stat label="LoRa RSSI" value={fmt(t?.rssi_dbm, 'dbm', p)} />
            <Stat label="LoRa SNR" value={fmt(t?.snr_db, 'db', p)} />
            <Stat label="Reception" value={d.reception_percent == null ? '—' : `${d.reception_percent}%`} hint={`${d.packets_lost ?? 0} packets lost`} />
            <Stat label="GPS fix" value={t?.gps_fix == null ? '—' : t.gps_fix ? 'Fix' : 'No fix'} tone={t?.gps_fix == null ? undefined : t.gps_fix ? 'ok' : 'warn'} />
            <Stat label="Satellites" value={t?.sats_used ?? '—'} hint={t?.sats_in_view != null ? `${t.sats_in_view} in view` : undefined} />
          </div>
          <Card title="Sensor health">
            <div className="flex flex-wrap gap-2">{health(t?.bmp_ok, 'BMP280')}{health(t?.mpu_ok, 'MPU6050')}{health(t?.gps_comm_ok, 'GPS link')}{health(d.receiver?.online, 'Receiver')}</div>
          </Card>
          <div className="grid gap-4 xl:grid-cols-3">
            <Card title={current ? 'Live position' : fix ? `Last known position (${time(fix.at, p)})` : 'Position'} className="xl:col-span-2">
              <MapView position={current ? [t!.latitude!, t!.longitude!] : fix ? [fix.latitude, fix.longitude] : null} stale={!current || q.data!.stale} />
            </Card>
            <Card title="Recent alerts" actions={<Link className="text-xs text-accent" to="/alerts">View all</Link>}>
              {alerts.data?.data.length ? (
                <ul className="space-y-3 text-sm">
                  {alerts.data.data.map((a) => (
                    <li key={a.id}><Badge tone={a.resolved_at ? 'muted' : severityTone[a.severity]}>{a.resolved_at ? 'resolved' : a.severity}</Badge>
                      <p className="mt-1">{a.message}</p><p className="text-xs text-muted">{time(a.triggered_at, p)}</p></li>
                  ))}
                </ul>
              ) : <Empty>No alerts.</Empty>}
            </Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Temperature and pressure, last 15 minutes">
              <LineGraph units={[unit('temp', p)[0], unit('pressure', p)[0]]} series={[
                { name: 'Temperature', data: column(h.data, 'temperature_c', unit('temp', p)[1]) },
                { name: 'Pressure', data: column(h.data, 'pressure_hpa', unit('pressure', p)[1]), axis: 1 }]} />
            </Card>
            <Card title="Acceleration and signal, last 15 minutes">
              <LineGraph units={['m/s²', 'dBm']} series={[
                { name: 'Acceleration', data: column(h.data, 'accel_magnitude') },
                { name: 'RSSI', data: column(h.data, 'rssi_dbm'), axis: 1 }]} />
            </Card>
          </div>
        </>
      )}
    </>
  );
}
export default function Dashboard() { return <DevicePage title="Mission control">{(id) => <View id={id} />}</DevicePage>; }
