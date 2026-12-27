#!/usr/bin/env node
// SIMULATED ESP32 receiver. Register a receiver and transmitter marked "demo", enable demo mode,
// then:  node simulate.mjs --url http://127.0.0.1:8088/api/v1 --key tcc_... --scenario gps-movement
// Optional: --tx DEMO-TX-01 --interval 5 --count 0 (0 = forever) --backfill 120 (past minutes)
import { createSimulator, SCENARIOS } from './payload.mjs';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((s) => s.trim().split(/\s+/)));
const url = (args.url ?? 'http://127.0.0.1:8088/api/v1').replace(/\/$/, '');
const key = args.key ?? process.env.TCC_DEVICE_KEY;
const scenario = args.scenario ?? 'normal';
if (!key || !SCENARIOS.includes(scenario)) {
  console.error(`Usage: node simulate.mjs --key <receiver key> [--url ...] [--scenario ${SCENARIOS.join('|')}]`);
  process.exit(1);
}
const interval = Number(args.interval ?? 5);
const count = Number(args.count ?? 0);
const sim = createSimulator({ transmitterId: args.tx ?? 'DEMO-TX-01', scenario });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function send(records, rx = sim.receiver()) {
  const res = await fetch(`${url}/telemetry/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Key': key },
    body: JSON.stringify({ receiver: rx, records }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${body.error?.code}: ${body.error?.message}`);
  return body.data;
}

const backfill = Number(args.backfill ?? 0);
if (backfill) {
  let batch = [];
  for (let ago = backfill * 60; ago > 0; ago -= 30) {
    batch.push(sim.record(new Date(Date.now() - ago * 1000)));
    if (batch.length === 20) await send(batch.splice(0));
  }
  if (batch.length) await send(batch);
  console.log(`[SIMULATED] back-filled ${backfill} minutes`);
}

const queue = [];
for (let i = 1; !count || i <= count; i++) {
  try {
    if (scenario === 'receiver-offline' && Math.floor(i / 8) % 2 === 1) {
      console.log('[SIMULATED] receiver offline, nothing sent');
    } else {
      const record = sim.record();
      if (scenario === 'invalid' && i % 3 === 0) record.bmp = { ok: true, temperature_c: 999 };
      queue.push(record);
      if (scenario !== 'delayed' || queue.length >= 6) {
        const batch = queue.splice(0);
        const result = await send(batch);
        console.log('[SIMULATED]', scenario, JSON.stringify(result));
        if (scenario === 'duplicate') console.log('[SIMULATED] resend', JSON.stringify(await send(batch)));
      }
    }
  } catch (e) {
    console.error(e.message);
  }
  if (!count || i < count) await sleep(interval * 1000);
}
