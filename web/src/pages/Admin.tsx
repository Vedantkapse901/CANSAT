import { useState, type FormEvent } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api } from '../lib/api';
import { time, useApp, usePoll } from '../lib/app';
import type { Device } from '../lib/types';
import { Badge, Card, ErrorBox, Field, Rows } from '../components/ui';

function useAction(after?: () => unknown) {
  const [error, setError] = useState<Error>();
  const run = async (fn: () => Promise<unknown>) => {
    setError(undefined);
    try { await fn(); await after?.(); return true; } catch (e) { setError(e as Error); return false; }
  };
  return { error, run };
}

interface UserRow { id: number; email: string; name: string; role: string; is_active: boolean; last_login_at: string | null; device_ids: number[] }
const blankUser = { id: 0, email: '', name: '', role: 'user', is_active: true, password: '', device_ids: [] as number[] };

function Users() {
  const { me } = useApp();
  const users = usePoll(() => api.get<UserRow[]>('/admin/users'), []);
  const devices = usePoll(() => api.get<Device[]>('/admin/devices'), []);
  const [edit, setEdit] = useState<typeof blankUser>();
  const { error, run } = useAction(users.refresh);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { id, password, ...rest } = edit!;
    const body = { ...rest, ...(password && { password }) };
    if (await run(() => id ? api.put(`/admin/users/${id}`, body) : api.post('/admin/users', body))) setEdit(undefined);
  };
  return (
    <>
      <ErrorBox error={error ?? users.error} />
      {edit && (
        <Card title={edit.id ? `Edit ${edit.email}` : 'New user'}>
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><input className="input" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Email"><input type="email" className="input" required value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
            <Field label={edit.id ? 'New password (leave blank to keep)' : 'Password (10+ characters)'}><input type="password" autoComplete="new-password" className="input" required={!edit.id} value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></Field>
            <Field label="Role"><select className="input" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}><option value="user">Standard user</option><option value="admin">Administrator</option></select></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} />Account enabled</label>
            <fieldset className="text-sm sm:col-span-2"><legend className="mb-1 text-muted">Assigned transmitters (administrators see all)</legend>
              {devices.data?.filter((d) => d.type === 'transmitter').map((d) => (
                <label key={d.id} className="mr-4 inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={edit.device_ids.includes(d.id)} onChange={(e) => setEdit({ ...edit, device_ids: e.target.checked ? [...edit.device_ids, d.id] : edit.device_ids.filter((x) => x !== d.id) })} />{d.name}
                </label>
              ))}
            </fieldset>
            <div className="flex gap-2 sm:col-span-2"><button className="btn btn-primary">Save</button><button type="button" className="btn" onClick={() => setEdit(undefined)}>Cancel</button></div>
          </form>
        </Card>
      )}
      <Card title="Users" actions={<button className="btn btn-primary" onClick={() => setEdit(blankUser)}>Add user</button>}>
        <div className="overflow-x-auto"><table className="data"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th /></tr></thead><tbody>
          {users.data?.map((u) => (
            <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td><Badge tone={u.is_active ? 'ok' : 'muted'}>{u.is_active ? 'Enabled' : 'Disabled'}</Badge></td><td>{time(u.last_login_at, me.preferences)}</td>
              <td className="space-x-1 whitespace-nowrap text-right"><button className="btn" onClick={() => setEdit({ ...u, password: '' })}>Edit</button>
                {u.id !== me.user.id && <button className="btn btn-danger" onClick={() => confirm(`Permanently delete ${u.email}?`) && run(() => api.del(`/admin/users/${u.id}`))}>Delete</button>}</td></tr>
          ))}
        </tbody></table></div>
      </Card>
    </>
  );
}

interface Key { id: number; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null }
const blankDevice = { id: 0, device_uid: '', type: 'transmitter', name: '', description: '', receiver_id: 0, history_interval_s: 0, is_demo: false, is_active: true };

function Devices() {
  const { me, reload } = useApp();
  const q = usePoll(() => api.get<Device[]>('/admin/devices'), [], 10);
  const [edit, setEdit] = useState<typeof blankDevice>();
  const [keys, setKeys] = useState<{ device: Device; list: Key[]; fresh?: string }>();
  const { error, run } = useAction(async () => { await q.refresh(); await reload(); });
  const receivers = q.data?.filter((d) => d.type === 'receiver') ?? [];
  const openKeys = async (device: Device, fresh?: string) => setKeys({ device, fresh, list: await api.get<Key[]>(`/admin/devices/${device.id}/keys`) });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { id, device_uid, type, is_demo, receiver_id, history_interval_s, ...rest } = edit!;
    const body = { ...rest, history_interval_s: history_interval_s || null, ...(type === 'transmitter' && { receiver_id: receiver_id || null }) };
    if (await run(() => id ? api.put(`/admin/devices/${id}`, body) : api.post('/admin/devices', { ...body, device_uid, type, is_demo }))) setEdit(undefined);
  };
  return (
    <>
      <ErrorBox error={error ?? q.error} />
      {edit && (
        <Card title={edit.id ? `Edit ${edit.device_uid}` : 'Register device'}>
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            <Field label="Device ID (e.g. TX-0001)"><input className="input" required disabled={!!edit.id} value={edit.device_uid} onChange={(e) => setEdit({ ...edit, device_uid: e.target.value.toUpperCase() })} /></Field>
            <Field label="Type"><select className="input" disabled={!!edit.id} value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value })}><option value="receiver">Receiver</option><option value="transmitter">Transmitter</option></select></Field>
            <Field label="Name"><input className="input" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Description"><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            {edit.type === 'transmitter' && <>
              <Field label="Receiver"><select className="input" value={edit.receiver_id} onChange={(e) => setEdit({ ...edit, receiver_id: Number(e.target.value) })}><option value={0}>Not assigned</option>{receivers.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.device_uid})</option>)}</select></Field>
              <Field label="History interval, seconds (0 = system default)"><input type="number" min={0} className="input" value={edit.history_interval_s} onChange={(e) => setEdit({ ...edit, history_interval_s: Number(e.target.value) })} /></Field>
            </>}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} />Enabled (unticking revokes access)</label>
            {!edit.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.is_demo} onChange={(e) => setEdit({ ...edit, is_demo: e.target.checked })} />Demo device (simulated data)</label>}
            <div className="flex gap-2 sm:col-span-2"><button className="btn btn-primary">Save</button><button type="button" className="btn" onClick={() => setEdit(undefined)}>Cancel</button></div>
          </form>
        </Card>
      )}
      {keys && (
        <Card title={`API keys for ${keys.device.name}`} actions={<button className="btn" onClick={() => setKeys(undefined)}>Close</button>}>
          {keys.fresh && (
            <div className="mb-3 rounded-lg border border-warn/40 p-3 text-sm">
              <p className="text-warn">Copy this key now. It will not be shown again.</p>
              <code className="mt-1 block break-all">{keys.fresh}</code>
              <button className="btn mt-2" onClick={() => navigator.clipboard.writeText(keys.fresh!)}>Copy</button>
            </div>
          )}
          <div className="mb-3 flex flex-wrap gap-2">
            {([['Generate key', false], ['Rotate (revoke old keys)', true]] as const).map(([label, rotate]) => (
              <button key={label} className="btn" onClick={() => (!rotate || confirm('The receiver stops uploading until you flash the new key. Continue?')) &&
                run(async () => { const r = await api.post<{ api_key: string }>(`/admin/devices/${keys.device.id}/keys`, { rotate }); await openKeys(keys.device, r.api_key); })}>{label}</button>
            ))}
          </div>
          <div className="overflow-x-auto"><table className="data"><thead><tr><th>Key starts</th><th>Created</th><th>Last used</th><th /></tr></thead><tbody>
            {keys.list.map((k) => (
              <tr key={k.id}><td><code>{k.prefix}…</code></td><td>{time(k.created_at, me.preferences)}</td><td>{time(k.last_used_at, me.preferences)}</td>
                <td className="text-right">{k.revoked_at ? <Badge tone="muted">Revoked</Badge> : <button className="btn btn-danger" onClick={() => confirm('Revoke this key?') && run(async () => { await api.del(`/admin/keys/${k.id}`); await openKeys(keys.device); })}>Revoke</button>}</td></tr>
            ))}
          </tbody></table></div>
        </Card>
      )}
      <Card title="Devices" actions={<button className="btn btn-primary" onClick={() => setEdit(blankDevice)}>Register device</button>}>
        <div className="overflow-x-auto"><table className="data"><thead><tr><th>Name</th><th>ID</th><th>Type</th><th>Receiver</th><th>Status</th><th /></tr></thead><tbody>
          {q.data?.map((d) => (
            <tr key={d.id}><td>{d.name} {d.is_demo && <Badge tone="accent">demo</Badge>}</td><td>{d.device_uid}</td><td>{d.type}</td>
              <td>{receivers.find((r) => r.id === d.receiver_id)?.device_uid ?? '—'}</td>
              <td><Badge tone={!d.is_active ? 'muted' : d.online ? 'ok' : 'bad'}>{!d.is_active ? 'Disabled' : d.online ? 'Online' : 'Offline'}</Badge></td>
              <td className="space-x-1 whitespace-nowrap text-right">
                {d.type === 'receiver' && <button className="btn" onClick={() => run(() => openKeys(d))}>Keys</button>}
                <button className="btn" onClick={() => setEdit({ ...d, description: d.description ?? '', receiver_id: d.receiver_id ?? 0, history_interval_s: d.history_interval_s ?? 0 })}>Edit</button>
                <button className="btn btn-danger" onClick={() => confirm(`Delete ${d.name} and ALL its telemetry permanently?`) && run(() => api.del(`/admin/devices/${d.id}`))}>Delete</button>
              </td></tr>
          ))}
        </tbody></table></div>
      </Card>
    </>
  );
}

interface Rule { id: number; device_id: number | null; name: string; type: string; threshold: number | null; hysteresis: number; latitude: number | null; longitude: number | null; radius_m: number | null; severity: string; cooldown_s: number; email: boolean; enabled: boolean }
const TYPES = ['temp_high', 'temp_low', 'pressure_high', 'pressure_low', 'accel_high', 'gyro_high', 'gps_fix_lost', 'gps_comm', 'bmp_fail', 'mpu_fail', 'lora_lost', 'rssi_low', 'loss_high', 'offline', 'upload_fail', 'geofence_enter', 'geofence_exit'];
const blankRule: Rule = { id: 0, device_id: null, name: '', type: 'temp_high', threshold: 40, hysteresis: 1, latitude: null, longitude: null, radius_m: 200, severity: 'warning', cooldown_s: 300, email: false, enabled: true };

function Rules() {
  const q = usePoll(() => api.get<Rule[]>('/admin/alert-rules'), []);
  const { devices } = useApp();
  const [edit, setEdit] = useState<Rule>();
  const { error, run } = useAction(q.refresh);
  const geo = edit?.type.startsWith('geofence');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { id, ...body } = edit!;
    if (await run(() => id ? api.put(`/admin/alert-rules/${id}`, body) : api.post('/admin/alert-rules', body))) setEdit(undefined);
  };
  const num = (k: keyof Rule, label: string) => (
    <Field label={label}><input type="number" step="any" className="input" value={(edit![k] as number | null) ?? ''} onChange={(e) => setEdit({ ...edit!, [k]: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
  );
  return (
    <>
      <ErrorBox error={error ?? q.error} />
      {edit && (
        <Card title={edit.id ? 'Edit rule' : 'New rule'}>
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
            <Field label="Name"><input className="input" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Type"><select className="input" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Device"><select className="input" value={edit.device_id ?? ''} onChange={(e) => setEdit({ ...edit, device_id: Number(e.target.value) || null })}><option value="">All devices</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            {geo ? <>{num('latitude', 'Centre latitude')}{num('longitude', 'Centre longitude')}{num('radius_m', 'Radius (m)')}</> : num('threshold', 'Threshold (sensor units; seconds for silence)')}
            {num('hysteresis', 'Hysteresis')}{num('cooldown_s', 'Cooldown (seconds)')}
            <Field label="Severity"><select className="input" value={edit.severity} onChange={(e) => setEdit({ ...edit, severity: e.target.value })}><option>info</option><option>warning</option><option>critical</option></select></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.enabled} onChange={(e) => setEdit({ ...edit, enabled: e.target.checked })} />Enabled</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.checked })} />Send email</label>
            <div className="flex gap-2 sm:col-span-3"><button className="btn btn-primary">Save</button><button type="button" className="btn" onClick={() => setEdit(undefined)}>Cancel</button></div>
          </form>
        </Card>
      )}
      <Card title="Alert rules and geofences" actions={<button className="btn btn-primary" onClick={() => setEdit(blankRule)}>Add rule</button>}>
        <div className="overflow-x-auto"><table className="data"><thead><tr><th>Name</th><th>Type</th><th>Limit</th><th>Severity</th><th>State</th><th /></tr></thead><tbody>
          {q.data?.map((r) => (
            <tr key={r.id}><td>{r.name}</td><td>{r.type}</td><td>{r.radius_m && r.type.startsWith('geo') ? `${r.radius_m} m` : r.threshold ?? '—'}</td><td>{r.severity}</td><td>{r.enabled ? 'On' : 'Off'}</td>
              <td className="space-x-1 whitespace-nowrap text-right"><button className="btn" onClick={() => setEdit(r)}>Edit</button><button className="btn btn-danger" onClick={() => confirm('Delete this rule and its alert history?') && run(() => api.del(`/admin/alert-rules/${r.id}`))}>Delete</button></td></tr>
          ))}
        </tbody></table></div>
      </Card>
    </>
  );
}

const LABELS: Record<string, string> = {
  app_name: 'Application name', logo_url: 'Logo URL (https, optional)', history_interval_s: 'History interval (s)', gps_interval_s: 'GPS route interval (s)',
  offline_after_s: 'Offline after (s)', stale_after_s: 'Stale after (s)', demo_mode: 'Demo mode (1 on, 0 off)', retention_history_days: 'Keep history, days (0 = forever)',
  retention_gps_days: 'Keep GPS, days (0 = forever)', retention_packet_days: 'Keep packet log, days', retention_alert_days: 'Keep alerts, days',
  retention_audit_days: 'Keep audit log, days', map_tile_url: 'Map tile URL', map_attribution: 'Map attribution',
};

interface ServerStats { tables: { name: string; approx_rows: number; size_kb: number }[]; php_version: string; database_version: string; server_time: string; smtp_configured: boolean; last_cron_at: string | null; disk_free_mb: number | null }

function System() {
  const { me, reload } = useApp();
  const stats = usePoll(() => api.get<ServerStats>('/admin/stats'), [], 30);
  const [values, setValues] = useState<Record<string, string>>();
  const loaded = usePoll(async () => { const s = await api.get<Record<string, string>>('/admin/settings'); setValues(s); return s; }, []);
  const [saved, setSaved] = useState(false);
  const { error, run } = useAction(reload);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setSaved(false);
    const changed = Object.fromEntries(Object.keys(LABELS).filter((k) => values![k] !== loaded.data![k]).map((k) => [k, values![k]]));
    if (!Object.keys(changed).length) return;
    if (Object.keys(changed).some((k) => k.startsWith('retention_')) && !confirm('Retention settings permanently delete older data at the next cron run. Continue?')) return;
    if (await run(() => api.put('/admin/settings', changed))) { setSaved(true); await loaded.refresh(); }
  };
  const s = stats.data;
  return (
    <>
      <ErrorBox error={error ?? stats.error ?? loaded.error} />
      <Card title="Server health">
        {s && <Rows items={[['PHP', s.php_version], ['Database', s.database_version], ['Server time', time(s.server_time, me.preferences)],
          ['Last cron run', s.last_cron_at ? time(s.last_cron_at, me.preferences) : 'Never: configure the cron job'], ['Email (SMTP)', s.smtp_configured ? 'Configured' : 'Not configured'], ['Free disk', s.disk_free_mb == null ? '—' : `${s.disk_free_mb} MB`]]} />}
      </Card>
      <Card title="System settings and branding">
        {values && (
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            {Object.entries(LABELS).map(([k, label]) => <Field key={k} label={label}><input className="input" value={values[k] ?? ''} onChange={(e) => setValues({ ...values, [k]: e.target.value })} /></Field>)}
            <div className="flex items-center gap-2 sm:col-span-2"><button className="btn btn-primary">Save settings</button>{saved && <span role="status" className="text-sm text-ok">Saved.</span>}
              <button type="button" className="btn btn-danger ml-auto" onClick={() => confirm('Permanently delete all simulated telemetry?') && run(() => api.post('/admin/demo/purge', { confirm: true }))}>Purge demo data</button></div>
          </form>
        )}
      </Card>
      <Card title="Database">
        <div className="overflow-x-auto"><table className="data"><thead><tr><th>Table</th><th>Rows (approx.)</th><th>Size KB</th></tr></thead><tbody>
          {s?.tables.map((t) => <tr key={t.name}><td>{t.name}</td><td>{t.approx_rows}</td><td>{t.size_kb}</td></tr>)}
        </tbody></table></div>
      </Card>
    </>
  );
}

interface Log { id: number; action: string; detail: string; ip: string; created_at: string; email: string | null }
function Logs() {
  const { me } = useApp();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const q = usePoll(() => api.page<Log[]>(`/admin/audit?filter=${filter}&page=${page}`), [filter, page]);
  return (
    <Card title="Audit and authentication logs" actions={
      <select aria-label="Log type" className="input w-auto" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}><option value="">All actions</option><option value="auth">Authentication only</option></select>}>
      <ErrorBox error={q.error} />
      <div className="overflow-x-auto"><table className="data"><thead><tr><th>Time</th><th>User</th><th>Action</th><th>Detail</th><th>IP</th></tr></thead><tbody>
        {q.data?.data.map((l) => <tr key={l.id}><td className="whitespace-nowrap">{time(l.created_at, me.preferences)}</td><td>{l.email ?? '—'}</td><td>{l.action}</td><td className="break-all">{l.detail}</td><td>{l.ip}</td></tr>)}
      </tbody></table></div>
      <div className="mt-3 flex justify-end gap-2"><button className="btn" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn" disabled={!q.data || page * q.data.meta.per_page >= q.data.meta.total} onClick={() => setPage(page + 1)}>Next</button></div>
    </Card>
  );
}

export default function Admin() {
  if (useApp().me.user.role !== 'admin') return <Navigate to="/" replace />;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Administration</h1>
      <nav className="flex flex-wrap gap-1" aria-label="Administration sections">
        {[['users', 'Users'], ['devices', 'Devices and keys'], ['rules', 'Alert rules'], ['system', 'System'], ['logs', 'Logs']].map(([to, label]) => (
          <NavLink key={to} to={`/admin/${to}`} className={({ isActive }) => `btn ${isActive ? 'btn-primary' : ''}`}>{label}</NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Navigate to="users" replace />} />
        <Route path="users" element={<Users />} />
        <Route path="devices" element={<Devices />} />
        <Route path="rules" element={<Rules />} />
        <Route path="system" element={<System />} />
        <Route path="logs" element={<Logs />} />
      </Routes>
    </div>
  );
}
