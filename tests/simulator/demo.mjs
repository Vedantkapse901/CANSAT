#!/usr/bin/env node
// One command demo: enables demo mode, registers SIMULATED devices and streams data.
//   TCC_ADMIN_PASSWORD=... node demo.mjs --url http://127.0.0.1:8088/api/v1 --email admin@example.test [--scenario gps-movement]
// Every row it creates belongs to devices flagged as demo and is labelled SIMULATED in all clients.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((s) => s.trim().split(/\s+/)));
const url = (args.url ?? 'http://127.0.0.1:8088/api/v1').replace(/\/$/, '');
const password = process.env.TCC_ADMIN_PASSWORD;
if (!args.email || !password) {
  console.error('Set TCC_ADMIN_PASSWORD and pass --email.');
  process.exit(1);
}
let token = '';
async function call(method, path, body) {
  const res = await fetch(url + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${path}: ${json.error.message}`);
  return json.data;
}
token = (await call('POST', '/auth/login', { email: args.email, password, client: 'mobile' })).access_token;
await call('PUT', '/admin/settings', { demo_mode: '1' });
let devices = await call('GET', '/admin/devices');
const ensure = async (uid, body) => devices.find((d) => d.device_uid === uid)?.id ?? (await call('POST', '/admin/devices', { device_uid: uid, is_demo: true, ...body })).id;
const rx = await ensure('DEMO-RX-01', { type: 'receiver', name: 'Simulated ground station' });
await ensure('DEMO-TX-01', { type: 'transmitter', name: 'Simulated CanSat', receiver_id: rx });
const { api_key } = await call('POST', `/admin/devices/${rx}/keys`, { rotate: true });

const child = spawn(process.execPath, [fileURLToPath(new URL('./simulate.mjs', import.meta.url)), '--url', url,
  '--scenario', args.scenario ?? 'gps-movement', '--backfill', args.backfill ?? '30', '--count', args.count ?? '0'],
{ stdio: 'inherit', env: { ...process.env, TCC_DEVICE_KEY: api_key } });
child.on('exit', (code) => process.exit(code ?? 0));
