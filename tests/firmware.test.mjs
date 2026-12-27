// node --test tests/firmware.test.mjs : the three copies of the packet header must be identical
// and its field sizes must add up to the documented 128 bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../firmware/${p}`, import.meta.url), 'utf8').replace(/\r/g, '');
const shared = read('shared/telemetry_packet.h');

test('sketch copies match the shared header', () => {
  assert.equal(read('transmitter/TRANSMITTER/telemetry_packet.h'), shared);
  assert.equal(read('receiver/RECEIVER/telemetry_packet.h'), shared);
});

test('sketch copies of the restart command header match', () => {
  const header = read('shared/link_command.h');
  assert.equal(read('transmitter/TRANSMITTER/link_command.h'), header);
  assert.equal(read('receiver/RECEIVER/link_command.h'), header);
});

test('packet fields total 128 bytes, as documented', () => {
  const body = /struct TelemetryPacket \{([\s\S]*?)\n\};/.exec(shared)[1].replace(/\/\/.*$/gm, '');
  const size = { uint8_t: 1, uint16_t: 2, int16_t: 2, uint32_t: 4, int32_t: 4 };
  let total = 0;
  for (const [, type, names] of body.matchAll(/(u?int(?:8|16|32)_t)\s+([^;]+);/g)) {
    for (const name of names.split(',')) total += size[type] * Number(/\[(\d+)\]/.exec(name)?.[1] ?? 1);
  }
  assert.equal(total, 128);
});

test('every JSON key the server reads is sent by the receiver and the simulator', () => {
  const php = readFileSync(new URL('../backend/src/Telemetry.php', import.meta.url), 'utf8');
  const normalise = php.slice(php.indexOf('function normalise('), php.indexOf('private static function store('));
  const keys = new Set([...normalise.matchAll(/\$(?:r|bmp|mpu|gps|b|m|p)\['([a-z0-9_]+)'\]/g)].map((x) => x[1]));
  assert.ok(keys.size > 40, 'key extraction looks broken');
  const ino = read('receiver/RECEIVER/RECEIVER.ino');
  const sim = readFileSync(new URL('./simulator/payload.mjs', import.meta.url), 'utf8');
  for (const k of keys) {
    assert.ok(ino.includes(`"${k}"`), `receiver does not send ${k}`);
    assert.match(sim, new RegExp(`\\b${k}\\b`), `simulator does not send ${k}`);
  }
});
