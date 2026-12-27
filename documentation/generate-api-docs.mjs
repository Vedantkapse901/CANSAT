// Regenerates openapi.yaml, postman_collection.json and example-payload.json.
// Run from anywhere: node documentation/generate-api-docs.mjs
import { writeFileSync } from 'node:fs';
import { createSimulator } from '../tests/simulator/payload.mjs';

const out = (name, value) => writeFileSync(new URL(name, import.meta.url), JSON.stringify(value, null, 2) + '\n');
const confirm = { confirm: true };
// tag, method, path, auth, summary, query, body
const R = [
  ['Device', 'post', '/telemetry/ingest', 'device', 'Upload one record', null, 'ingest'],
  ['Device', 'post', '/telemetry/batch', 'device', 'Upload up to 20 records, or a heartbeat', null, 'batch'],
  ['System', 'get', '/health', 'none', 'Server and database health'],
  ['Auth', 'get', '/auth/csrf', 'none', 'Start a browser session and get the CSRF token'],
  ['Auth', 'post', '/auth/login', 'none', 'Sign in', null, { email: 'admin@example.com', password: 'your-password', client: 'mobile' }],
  ['Auth', 'post', '/auth/refresh', 'none', 'Rotate mobile tokens', null, { refresh_token: '…' }],
  ['Auth', 'post', '/auth/logout', 'user', 'Sign out'],
  ['Auth', 'get', '/auth/me', 'user', 'Current user, preferences, app settings'],
  ['Auth', 'put', '/auth/profile', 'user', 'Update name and preferences', null, { name: 'Name', preferences: { theme: 'dark', units: 'metric', refresh_seconds: 5 } }],
  ['Auth', 'post', '/auth/password', 'user', 'Change password', null, { current_password: '…', new_password: '…' }],
  ['Auth', 'post', '/auth/forgot', 'none', 'Email a reset link', null, { email: 'user@example.com' }],
  ['Auth', 'post', '/auth/reset', 'none', 'Set a new password with a reset token', null, { token: '…', password: '…' }],
  ['Auth', 'post', '/auth/totp/setup', 'admin', 'Create a 2FA secret'],
  ['Auth', 'post', '/auth/totp/enable', 'admin', 'Turn 2FA on', null, { code: '123456' }],
  ['Auth', 'post', '/auth/totp/disable', 'admin', 'Turn 2FA off', null, { password: '…' }],
  ['Data', 'get', '/devices', 'user', 'Visible devices'],
  ['Data', 'get', '/devices/{id}', 'user', 'Device with counters'],
  ['Data', 'get', '/devices/{id}/status', 'user', 'Online state, counters, last valid fix, receiver'],
  ['Data', 'get', '/devices/{id}/gps/history', 'user', 'Route and distance', 'range'],
  ['Data', 'get', '/devices/{id}/diagnostics', 'user', 'Link quality and restarts', 'range'],
  ['Data', 'get', '/telemetry/latest', 'user', 'Newest reading', 'device'],
  ['Data', 'get', '/telemetry/history', 'user', 'Aggregated series', 'series'],
  ['Data', 'get', '/telemetry/statistics', 'user', 'Min, max, average', 'series'],
  ['Data', 'get', '/alerts', 'user', 'Alerts, paginated', 'alerts'],
  ['Data', 'post', '/alerts/{id}/acknowledge', 'user', 'Acknowledge an alert'],
  ['Data', 'get', '/export/csv', 'user', 'CSV export', 'export'],
  ['Data', 'get', '/export/excel', 'user', 'XLSX export (up to 20000 rows)', 'export'],
  ['Data', 'get', '/export/pdf', 'user', 'PDF report (up to 2000 rows)', 'export'],
  ['Admin', 'get', '/admin/users', 'admin', 'List users'],
  ['Admin', 'post', '/admin/users', 'admin', 'Create user', null, { email: 'user@example.com', name: 'User', password: 'at-least-10-chars', role: 'user', device_ids: [] }],
  ['Admin', 'put', '/admin/users/{id}', 'admin', 'Update, disable or assign devices', null, { is_active: true, device_ids: [2] }],
  ['Admin', 'delete', '/admin/users/{id}', 'admin', 'Delete user', null, confirm],
  ['Admin', 'get', '/admin/devices', 'admin', 'All devices'],
  ['Admin', 'post', '/admin/devices', 'admin', 'Register device', null, { device_uid: 'TX-0001', type: 'transmitter', name: 'CanSat', receiver_id: 1 }],
  ['Admin', 'put', '/admin/devices/{id}', 'admin', 'Update device', null, { name: 'CanSat', history_interval_s: 30, is_active: true }],
  ['Admin', 'delete', '/admin/devices/{id}', 'admin', 'Delete device and its data', null, confirm],
  ['Admin', 'get', '/admin/devices/{id}/keys', 'admin', 'List key metadata'],
  ['Admin', 'post', '/admin/devices/{id}/keys', 'admin', 'Create or rotate a key', null, { rotate: false }],
  ['Admin', 'delete', '/admin/keys/{id}', 'admin', 'Revoke key', null, confirm],
  ['Admin', 'get', '/admin/alert-rules', 'admin', 'List rules'],
  ['Admin', 'post', '/admin/alert-rules', 'admin', 'Create rule', null, { name: 'Launch site exit', type: 'geofence_exit', latitude: 18.52, longitude: 73.85, radius_m: 500 }],
  ['Admin', 'put', '/admin/alert-rules/{id}', 'admin', 'Update rule', null, { threshold: 40 }],
  ['Admin', 'delete', '/admin/alert-rules/{id}', 'admin', 'Delete rule', null, confirm],
  ['Admin', 'get', '/admin/settings', 'admin', 'System settings'],
  ['Admin', 'put', '/admin/settings', 'admin', 'Update settings', null, { app_name: 'Telemetry Control Center' }],
  ['Admin', 'get', '/admin/stats', 'admin', 'Database and server health'],
  ['Admin', 'get', '/admin/audit', 'admin', 'Audit log'],
  ['Admin', 'post', '/admin/demo/purge', 'admin', 'Delete simulated data', null, confirm],
];
const Q = {
  range: ['range', 'from', 'to'], device: ['device_id'], series: ['device_id', 'range', 'from', 'to', 'fields', 'points'],
  alerts: ['device_id', 'status', 'page', 'per_page'], export: ['device_id', 'range', 'from', 'to'],
};

// The example comes from the simulator so it always carries every field.
const sim = createSimulator({ transmitterId: 'TX-0001', receiverId: 'RX-0001' });
const record = sim.record(new Date('2026-12-27T16:30:00Z'));
const receiver = sim.receiver();
const examples = { ingest: { receiver, record }, batch: { receiver, records: [record] } };
out('example-payload.json', examples.batch);

const error = { $ref: '#/components/responses/Error' };
const paths = {};
const folders = {};
for (const [tag, method, p, auth, summary, query, body] of R) {
  const example = typeof body === 'string' ? examples[body] : body;
  const parameters = [
    ...(p.includes('{id}') ? [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }] : []),
    ...(Q[query] ?? []).map((n) => ({ name: n, in: 'query', required: n === 'device_id' && query !== 'alerts',
      schema: n === 'range' ? { type: 'string', enum: ['15m', '1h', '24h', '7d', '30d'] } : { type: 'string' } })),
  ];
  (paths[p] ??= {})[method] = {
    tags: [tag], summary,
    security: auth === 'none' ? [] : auth === 'device' ? [{ deviceKey: [] }] : [{ bearer: [] }, { session: [], csrf: [] }],
    ...(parameters.length && { parameters }),
    ...(example && { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' }, example } } } }),
    responses: { 200: { description: 'Success envelope {ok:true,data,meta?}' }, default: error },
  };

  const suffix = query === 'alerts' ? '?status=all' : query === 'range' ? '?range=1h' : query === 'device' ? '?device_id={{deviceId}}' : query ? '?device_id={{deviceId}}&range=1h' : '';
  (folders[tag] ??= []).push({
    name: `${method.toUpperCase()} ${p}`,
    ...(p === '/auth/login' && { event: [{ listen: 'test', script: { exec: ["pm.collectionVariables.set('accessToken', pm.response.json().data.access_token);"] } }] }),
    request: {
      method: method.toUpperCase(), description: summary, url: '{{baseUrl}}' + p.replace('{id}', '1') + suffix,
      header: [
        ...(auth === 'device' ? [{ key: 'X-Device-Key', value: '{{deviceKey}}' }] : []),
        ...(auth === 'user' || auth === 'admin' ? [{ key: 'Authorization', value: 'Bearer {{accessToken}}' }] : []),
        ...(example ? [{ key: 'Content-Type', value: 'application/json' }] : []),
      ],
      ...(example && { body: { mode: 'raw', raw: JSON.stringify(example, null, 2) } }),
    },
  });
}

// JSON is valid YAML, so this is a valid .yaml OpenAPI document.
out('openapi.yaml', {
  openapi: '3.1.0',
  info: { title: 'Telemetry Control Center API', version: '1.0.0', description: 'Error codes are listed in API_CONTRACT.md.' },
  servers: [{ url: 'https://telemetry.example.com/api/v1' }],
  paths,
  components: {
    securitySchemes: {
      deviceKey: { type: 'apiKey', in: 'header', name: 'X-Device-Key' }, bearer: { type: 'http', scheme: 'bearer' },
      session: { type: 'apiKey', in: 'cookie', name: 'tcc_session' }, csrf: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
    },
    responses: { Error: { description: 'Error envelope {ok:false,error:{code,message}}' } },
  },
});
out('postman_collection.json', {
  info: { name: 'Telemetry Control Center', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  variable: [{ key: 'baseUrl', value: 'http://127.0.0.1:8088/api/v1' }, { key: 'accessToken', value: '' }, { key: 'deviceKey', value: '' }, { key: 'deviceId', value: '1' }],
  item: Object.entries(folders).map(([name, item]) => ({ name, item })),
});
console.log(`${R.length} endpoints documented`);
