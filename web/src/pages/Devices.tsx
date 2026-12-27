import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { duration, time, useApp } from '../lib/app';
import { Badge, Card, Empty } from '../components/ui';

export default function Devices() {
  const { me, devices, selectDevice } = useApp();
  const [notice, setNotice] = useState('');
  const restart = async (id: number, name: string) => {
    if (!confirm(`Restart ${name}? It stops sending for a short time. Keep a CanSat still while it restarts.`)) return;
    try {
      await api.post(`/admin/devices/${id}/reboot`, { confirm: true });
      setNotice(`Restart requested for ${name}. It should happen within about 30 seconds if the boards are online.`);
    } catch (e) {
      setNotice((e as Error).message);
    }
  };
  // Transmitters first: the receiver passes their command on before it restarts itself.
  const restartAll = async () => {
    if (!confirm('Restart both boards? They stop sending for a short time. Keep the CanSat still while it restarts.')) return;
    const real = devices.filter((d) => !d.is_demo).sort((a) => (a.type === 'transmitter' ? -1 : 1));
    try {
      for (const d of real) await api.post(`/admin/devices/${d.id}/reboot`, { confirm: true });
      setNotice('Restart requested for both boards. Allow up to 30 seconds.');
    } catch (e) {
      setNotice((e as Error).message);
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Devices</h1>
        {me.user.role === 'admin' && (
          <span className="flex flex-wrap gap-2">
            <button className="btn" onClick={restartAll}>Restart both boards</button>
            <Link className="btn btn-primary" to="/admin/devices">Manage devices and keys</Link>
          </span>
        )}
      </div>
      {notice && <p role="status" className="text-sm text-ok">{notice}</p>}
      {!devices.length && <Empty>No devices are assigned to you.</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {devices.map((d) => (
          <Card key={d.id} title={d.type} actions={<span className="flex gap-1">{d.is_demo && <Badge tone="accent">SIMULATED</Badge>}<Badge tone={d.online ? 'ok' : 'bad'}>{d.online ? 'Online' : 'Offline'}</Badge></span>}>
            <p className="text-lg font-semibold">{d.name}</p>
            <p className="text-sm text-muted">{d.device_uid} · firmware {d.firmware_version ?? '—'}</p>
            {d.description && <p className="mt-2 text-sm">{d.description}</p>}
            <p className="mt-2 text-xs text-muted">Last communication {time(d.last_seen_at, me.preferences)} ({duration(d.age_seconds)} ago)</p>
            {d.type === 'transmitter' && <Link className="btn mt-3" to="/diagnostics" onClick={() => selectDevice(d.id)}>Activity and diagnostics</Link>}
            {me.user.role === 'admin' && !d.is_demo && <button className="btn mt-3 ml-2" onClick={() => restart(d.id, d.name)}>Restart</button>}
          </Card>
        ))}
      </div>
    </div>
  );
}
