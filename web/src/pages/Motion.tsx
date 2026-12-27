import { lazy, Suspense } from 'react';
import { fmt, useApp } from '../lib/app';
import { LineGraph } from '../components/Chart';
import { Card, Rows, Skeleton, Stat } from '../components/ui';
import { column, DevicePage, Freshness, useHistory, useLatest } from './common';

const Model3D = lazy(() => import('../components/Model3D'));

function View({ id }: { id: number }) {
  const p = useApp().me.preferences;
  const q = useLatest(id);
  const h = useHistory(id, '15m', 'accel_x,accel_y,accel_z,gyro_x,gyro_y,gyro_z,accel_magnitude,gyro_magnitude');
  const t = q.data?.telemetry;
  return (
    <>
      <Freshness q={q} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Acceleration magnitude" value={fmt(t?.accel_magnitude, 'accel', p)} />
        <Stat label="Angular velocity" value={fmt(t?.gyro_magnitude, 'gyro', p)} />
        <Stat label="Motion" value={t?.motion_status ?? '—'} />
        <Stat label="Calibration" value={t?.calibrated == null ? '—' : t.calibrated ? 'Calibrated' : 'Not calibrated'} tone={t?.calibrated === false ? 'warn' : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Orientation" className="lg:col-span-2">
          <Suspense fallback={<Skeleton className="h-72" />}><Model3D roll={t?.roll_deg ?? null} pitch={t?.pitch_deg ?? null} yaw={t?.yaw_deg ?? null} /></Suspense>
        </Card>
        <Card title="Latest sample">
          <Rows items={[
            ['Accel X', fmt(t?.accel_x, 'accel', p)], ['Accel Y', fmt(t?.accel_y, 'accel', p)], ['Accel Z', fmt(t?.accel_z, 'accel', p)],
            ['Gyro X', fmt(t?.gyro_x, 'gyro', p)], ['Gyro Y', fmt(t?.gyro_y, 'gyro', p)], ['Gyro Z', fmt(t?.gyro_z, 'gyro', p)],
            ['Roll', fmt(t?.roll_deg, 'deg', p)], ['Pitch', fmt(t?.pitch_deg, 'deg', p)], ['Yaw (relative)', fmt(t?.yaw_deg, 'deg', p)],
            ['MPU temperature', fmt(t?.mpu_temperature_c, 'temp', p)], ['Sensor errors', t?.mpu_errors ?? '—']]} />
        </Card>
      </div>
      <Card title="Accelerometer, last 15 minutes"><LineGraph units={['m/s²']} series={['x', 'y', 'z'].map((a) => ({ name: a.toUpperCase(), data: column(h.data, `accel_${a}`) }))} /></Card>
      <Card title="Gyroscope, last 15 minutes"><LineGraph units={['°/s']} series={['x', 'y', 'z'].map((a) => ({ name: a.toUpperCase(), data: column(h.data, `gyro_${a}`) }))} /></Card>
      <p className="text-xs text-muted">Graphs show sampled snapshots from the stored history, not the sensor's full-rate signal.</p>
    </>
  );
}
export default function Motion() { return <DevicePage title="Motion">{(id) => <View id={id} />}</DevicePage>; }
