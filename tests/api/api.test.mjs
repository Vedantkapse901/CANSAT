import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { createSimulator } from '../simulator/payload.mjs';

const base = process.env.TCC_BASE;
const password = process.env.TCC_ADMIN_PASSWORD;

function client() {
  let cookie = '';
  let csrf = '';
  let bearer = '';
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const set = res.headers.getSetCookie().map((c) => c.split(';')[0]);
    if (set.length) cookie = set.at(-1);
    const type = res.headers.get('content-type') ?? '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, body: data, type };
  };
  return {
    call,
    async login(email, pass) {
      csrf = (await call('GET', '/auth/csrf')).body.data.csrf_token;
      const r = await call('POST', '/auth/login', { email, password: pass });
      if (r.status === 200) csrf = r.body.data.csrf_token;
      return r;
    },
    setBearer(t) { bearer = t; },
  };
}

const admin = client();
const ids = {};
let key;
const sim = createSimulator({ transmitterId: 'TX-0001', receiverId: 'RX-0001' });
const upload = (records, k = key, rx = sim.receiver()) =>
  client().call('POST', '/telemetry/batch', { receiver: rx, records }, { 'X-Device-Key': k });

test('health is public, data is not', async () => {
  assert.equal((await client().call('GET', '/health')).status, 200);
  assert.equal((await client().call('GET', '/devices')).status, 401);
});

test('login: CSRF required, bad password rejected, good password works', async () => {
  const c = client();
  assert.equal((await c.call('POST', '/auth/login', { email: 'admin@example.test', password })).status, 403);
  assert.equal((await client().login('admin@example.test', 'wrong-password-x')).status, 401);
  assert.equal((await admin.login('admin@example.test', password)).status, 200);
  assert.equal((await admin.call('GET', '/auth/me')).body.data.user.role, 'admin');
});

test('admin registers devices and issues a key', async () => {
  ids.rx = (await admin.call('POST', '/admin/devices', { device_uid: 'RX-0001', type: 'receiver', name: 'Ground station' })).body.data.id;
  ids.tx = (await admin.call('POST', '/admin/devices', { device_uid: 'TX-0001', type: 'transmitter', name: 'CanSat', receiver_id: ids.rx })).body.data.id;
  const k = await admin.call('POST', `/admin/devices/${ids.rx}/keys`, {});
  key = k.body.data.api_key;
  assert.match(key, /^tcc_[0-9a-f]{48}$/);
  const list = await admin.call('GET', `/admin/devices/${ids.rx}/keys`);
  assert.ok(!JSON.stringify(list.body).includes(key), 'plaintext key must not be listed');
});

test('session writes without CSRF token are refused', async () => {
  const r = await admin.call('POST', '/admin/devices', { device_uid: 'ZZZ', type: 'receiver', name: 'x' }, { 'X-CSRF-Token': 'nope' });
  assert.equal(r.status, 403);
});

test('device key authentication', async () => {
  assert.equal((await upload([], 'tcc_wrong')).status, 401);
  assert.equal((await upload([])).status, 200);
});

test('insert, latest update, duplicate prevention', async () => {
  const rec = sim.record();
  assert.deepEqual((await upload([rec])).body.data.accepted, 1);
  const again = (await upload([rec])).body.data;
  assert.equal(again.accepted, 0);
  assert.equal(again.duplicate, 1);
  const latest = (await admin.call('GET', `/telemetry/latest?device_id=${ids.tx}`)).body.data;
  assert.equal(latest.telemetry.sequence, rec.sequence);
  assert.equal(latest.telemetry.temperature_c, rec.bmp.temperature_c);
  assert.equal(latest.device.packets_duplicate, 1);
  assert.equal(latest.stale, false);
  assert.ok(latest.telemetry.maps_url.includes('google.com/maps'));
});

test('a delayed packet does not overwrite newer live data and repairs the loss count', async () => {
  const early = sim.record(new Date(Date.now() - 20000));
  const late = sim.record();
  await upload([late]);
  let st = (await admin.call('GET', `/devices/${ids.tx}/status`)).body.data;
  assert.equal(st.packets_lost, 1);
  await upload([early]);
  const latest = (await admin.call('GET', `/telemetry/latest?device_id=${ids.tx}`)).body.data;
  assert.equal(latest.telemetry.sequence, late.sequence);
  st = (await admin.call('GET', `/devices/${ids.tx}/status`)).body.data;
  assert.equal(st.packets_lost, 0);
});

test('history is sampled, not one row per packet', async () => {
  const before = (await admin.call('GET', `/telemetry/statistics?device_id=${ids.tx}`)).body.data.samples;
  await upload([sim.record(), sim.record(), sim.record()]);
  const after = (await admin.call('GET', `/telemetry/statistics?device_id=${ids.tx}`)).body.data.samples;
  assert.equal(after, before);
  const old = [300, 240, 180, 120].map((s) => sim.record(new Date(Date.now() - s * 1000)));
  await upload(old);
  const more = (await admin.call('GET', `/telemetry/statistics?device_id=${ids.tx}`)).body.data.samples;
  assert.equal(more, after + 4);
});

test('no GPS fix and failed sensor are stored as null, last valid location kept', async () => {
  const rec = sim.record();
  rec.gps = { ...rec.gps, fix: false, latitude: 0, longitude: 0, speed_kmh: 0 };
  rec.bmp = { ok: false, temperature_c: 0, pressure_hpa: 0 };
  assert.equal((await upload([rec])).body.data.accepted, 1);
  const d = (await admin.call('GET', `/telemetry/latest?device_id=${ids.tx}`)).body.data;
  assert.equal(d.telemetry.latitude, null);
  assert.equal(d.telemetry.speed_kmh, null);
  assert.equal(d.telemetry.temperature_c, null);
  assert.equal(d.telemetry.pressure_hpa, null);
  assert.equal(d.telemetry.maps_url, null);
  assert.ok(d.device.last_valid_location.latitude > 18);
});

test('invalid records are rejected individually and counted', async () => {
  const bad = sim.record();
  bad.bmp.temperature_c = 999;
  const wrongVersion = { ...sim.record(), protocol_version: 9 };
  const stranger = { ...sim.record(), transmitter_id: 'TX-NOPE' };
  const r = (await upload([bad, wrongVersion, stranger, sim.record()])).body.data;
  assert.equal(r.accepted, 1);
  assert.equal(r.rejected.length, 3);
  assert.ok((await admin.call('GET', `/devices/${ids.tx}/status`)).body.data.packets_invalid >= 2);
});

test('malformed and oversized bodies', async () => {
  const c = client();
  assert.equal((await c.call('POST', '/telemetry/batch', '{not json', { 'X-Device-Key': key })).status, 400);
  assert.equal((await c.call('POST', '/telemetry/batch', JSON.stringify({ x: 'a'.repeat(70000) }), { 'X-Device-Key': key })).status, 413);
  assert.equal((await upload(Array.from({ length: 21 }, () => sim.record()))).status, 422);
});

test('transmitter restart is detected', async () => {
  const reboot = createSimulator({ transmitterId: 'TX-0001' });
  await upload([reboot.record()]);
  const d = (await admin.call('GET', `/devices/${ids.tx}/diagnostics`)).body.data;
  assert.equal(d.restarts.length, 1);
  assert.ok(d.link.length > 0);
});

test('alerts: raise once, hysteresis holds, resolve, acknowledge', async () => {
  const s = createSimulator({ transmitterId: 'TX-0001' });
  const at = async (temp) => { const r = s.record(); r.bmp.temperature_c = temp; await upload([r]); };
  const open = async () => (await admin.call('GET', `/alerts?device_id=${ids.tx}&status=open`)).body.data.filter((a) => a.message.startsWith('High temperature'));
  await at(50);
  await at(51);
  assert.equal((await open()).length, 1);
  await at(44); // inside the 2 degree hysteresis band
  assert.equal((await open()).length, 1);
  const [alert] = await open();
  assert.equal((await admin.call('POST', `/alerts/${alert.id}/acknowledge`, {})).status, 200);
  await at(30);
  assert.equal((await open()).length, 0);
});

test('history, GPS route and export', async () => {
  const h = (await admin.call('GET', `/telemetry/history?device_id=${ids.tx}&range=1h&points=10&fields=temperature_c,rssi_dbm,password_hash`)).body.data;
  assert.deepEqual(h.fields, ['temperature_c', 'rssi_dbm']);
  assert.ok(h.points.length <= 11);
  const g = (await admin.call('GET', `/devices/${ids.tx}/gps/history?range=1h`)).body.data;
  assert.ok(g.points.length > 0);
  const csv = await admin.call('GET', `/export/csv?device_id=${ids.tx}&range=1h`);
  assert.ok(csv.body.toString().startsWith('"Time (UTC)"'));
  const xlsx = await admin.call('GET', `/export/excel?device_id=${ids.tx}&range=1h`);
  assert.equal(xlsx.body.subarray(0, 2).toString(), 'PK');
  const pdf = await admin.call('GET', `/export/pdf?device_id=${ids.tx}&range=1h`);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
});

test('user sees only assigned devices and no admin endpoints', async () => {
  const pass = 'viewer-password-1';
  const created = await admin.call('POST', '/admin/users', { email: 'viewer@example.test', name: 'Viewer', password: pass, role: 'user' });
  assert.equal(created.status, 200);
  const viewer = client();
  await viewer.login('viewer@example.test', pass);
  assert.deepEqual((await viewer.call('GET', '/devices')).body.data, []);
  assert.equal((await viewer.call('GET', `/telemetry/latest?device_id=${ids.tx}`)).status, 404);
  assert.equal((await viewer.call('GET', `/export/csv?device_id=${ids.tx}`)).status, 404);
  assert.deepEqual((await viewer.call('GET', '/alerts')).body.data, []);
  assert.equal((await viewer.call('GET', '/admin/users')).status, 403);
  await admin.call('PUT', `/admin/users/${created.body.data.id}`, { device_ids: [ids.tx] });
  assert.equal((await viewer.call('GET', `/telemetry/latest?device_id=${ids.tx}`)).status, 200);
});

test('mobile tokens rotate; reuse of a spent refresh token revokes the session', async () => {
  const m = client();
  const login = (await m.call('POST', '/auth/login', { email: 'admin@example.test', password, client: 'mobile' })).body.data;
  m.setBearer(login.access_token);
  assert.equal((await m.call('GET', '/auth/me')).status, 200);
  const next = (await m.call('POST', '/auth/refresh', { refresh_token: login.refresh_token })).body.data;
  assert.ok(next.access_token);
  assert.equal((await m.call('POST', '/auth/refresh', { refresh_token: login.refresh_token })).status, 401);
  m.setBearer(next.access_token);
  assert.equal((await m.call('GET', '/auth/me')).status, 401);
});

test('demo devices are refused while demo mode is off', async () => {
  const rx = (await admin.call('POST', '/admin/devices', { device_uid: 'DEMO-RX-01', type: 'receiver', name: 'Sim RX', is_demo: true })).body.data.id;
  const demoKey = (await admin.call('POST', `/admin/devices/${rx}/keys`, {})).body.data.api_key;
  assert.equal((await upload([], demoKey)).status, 403);
  await admin.call('PUT', '/admin/settings', { demo_mode: '1' });
  assert.equal((await upload([], demoKey)).status, 200);
});

test('silent devices raise offline alerts from cron', async () => {
  const rules = (await admin.call('GET', '/admin/alert-rules')).body.data;
  const offline = rules.find((r) => r.type === 'offline');
  await admin.call('PUT', `/admin/alert-rules/${offline.id}`, { threshold: 1 });
  await new Promise((r) => setTimeout(r, 6500));
  execFileSync(process.env.TCC_PHP, [path.join(process.env.TCC_ROOT, 'backend/bin/cron.php')], { env: process.env });
  const open = (await admin.call('GET', '/alerts?status=open&per_page=100')).body.data;
  assert.ok(open.some((a) => a.message.startsWith('Device offline') && a.device_id === ids.tx));
});

test('cron retention deletes only what a policy covers', async () => {
  const count = async () => (await admin.call('GET', `/telemetry/statistics?device_id=${ids.tx}&range=30d`)).body.data.samples;
  await upload([sim.record(new Date(Date.now() - 3 * 86400000))]);
  const before = await count();
  const cron = () => execFileSync(process.env.TCC_PHP, [path.join(process.env.TCC_ROOT, 'backend/bin/cron.php')], { env: process.env });
  cron();
  assert.equal(await count(), before, '0 days means keep forever');
  await admin.call('PUT', '/admin/settings', { retention_history_days: '1' });
  cron();
  assert.equal(await count(), before - 1);
});

test('restart request: admin only, delivered to the receiver exactly once', async () => {
  const list = (await admin.call('GET', '/admin/devices')).body.data;
  const tx = list.find((d) => d.device_uid === 'TX-0001');
  assert.equal((await client().call('POST', `/admin/devices/${tx.id}/reboot`, { confirm: true })).status, 401);
  assert.equal((await admin.call('POST', `/admin/devices/${tx.id}/reboot`, {})).status, 422);
  assert.equal((await admin.call('POST', `/admin/devices/${tx.id}/reboot`, { confirm: true })).status, 200);
  assert.ok(!Object.keys((await admin.call('GET', '/admin/settings')).body.data).some((k) => k.startsWith('reboot:')));
  assert.deepEqual((await upload([])).body.data.commands, [{ device_id: 'TX-0001', type: 'reboot' }]);
  assert.deepEqual((await upload([])).body.data.commands, []);
});

test('revoked key stops working', async () => {
  const [k] = (await admin.call('GET', `/admin/devices/${ids.rx}/keys`)).body.data;
  assert.equal((await admin.call('DELETE', `/admin/keys/${k.id}`, {})).status, 422);
  assert.equal((await admin.call('DELETE', `/admin/keys/${k.id}`, { confirm: true })).status, 200);
  assert.equal((await upload([])).status, 401);
});

test('login attempts are rate limited', async () => {
  let status;
  for (let i = 0; i < 9; i++) status = (await client().login('brute@example.test', 'guess-guess-guess')).status;
  assert.equal(status, 429);
});
