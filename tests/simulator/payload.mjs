// SIMULATED telemetry. Never point this at a production transmitter.
export const SCENARIOS = [
  'normal', 'temperature', 'pressure', 'movement', 'gps-movement', 'gps-lost', 'sensor-failure',
  'packet-loss', 'weak-signal', 'receiver-offline', 'delayed', 'duplicate', 'invalid',
];

export function createSimulator({ transmitterId = 'DEMO-TX-01', receiverId = 'DEMO-RX-01', scenario = 'normal', lat = 18.52043, lon = 73.85674 } = {}) {
  const boot = Math.floor(Math.random() * 0xffffffff);
  const started = Date.now();
  let seq = 0;
  let yaw = 0;
  let pos = { lat, lon };
  let fixLost = 0;
  let hadFix = true;
  const noise = (a) => (Math.random() - 0.5) * 2 * a;
  const r = (v, d = 2) => Number(v.toFixed(d));

  function record(at = new Date()) {
    seq += 1;
    if (scenario === 'packet-loss' && Math.random() < 0.35) seq += 1 + Math.floor(Math.random() * 3);
    const t = seq * 5;
    const moving = scenario === 'movement';
    const travelling = scenario === 'gps-movement';
    const fix = !(scenario === 'gps-lost' && Math.floor(seq / 6) % 2 === 1);
    if (hadFix && !fix) fixLost += 1;
    hadFix = fix;
    if (travelling) pos = { lat: pos.lat + 0.00018 + noise(0.00002), lon: pos.lon + 0.00012 + noise(0.00002) };
    const roll = moving ? 35 * Math.sin(t / 11) : noise(0.8);
    const pitch = moving ? 25 * Math.cos(t / 13) : noise(0.8);
    yaw = ((yaw + (moving ? 17 : noise(0.3)) + 540) % 360) - 180;
    const temp = 27 + noise(0.15) + (scenario === 'temperature' ? 22 * Math.abs(Math.sin(seq / 12)) : 0);
    const pressure = 948 + noise(0.2) + (scenario === 'pressure' ? 40 * Math.sin(seq / 10) : 0);
    const bmpOk = scenario !== 'sensor-failure';
    const g = 9.81;
    const weak = scenario === 'weak-signal';
    return {
      protocol_version: 1,
      transmitter_id: transmitterId,
      boot_id: boot,
      sequence: seq,
      tx_uptime_s: t,
      tx_firmware_version: 'sim-1.0',
      tx_interval_ms: 5000,
      tx_completed: seq - 1,
      packet_size: 128,
      rx_uptime_ms: Date.now() - started,
      rx_time: at.toISOString(),
      rssi_dbm: Math.round((weak ? -118 : -82) + noise(4)),
      snr_db: r((weak ? -9 : 8) + noise(1.5)),
      bmp: {
        ok: bmpOk,
        temperature_c: bmpOk ? r(temp) : null,
        pressure_hpa: bmpOk ? r(pressure) : null,
        baro_altitude_m: bmpOk ? r(44330 * (1 - (pressure / 1013.25) ** 0.1903)) : null,
        sea_level_hpa: 1013.25,
        errors: bmpOk ? 0 : seq,
      },
      mpu: {
        ok: true,
        calibrated: true,
        moving,
        accel_x: r(-g * Math.sin((pitch * Math.PI) / 180) + noise(moving ? 3 : 0.04), 3),
        accel_y: r(g * Math.sin((roll * Math.PI) / 180) + noise(moving ? 3 : 0.04), 3),
        accel_z: r(g * Math.cos((roll * Math.PI) / 180) * Math.cos((pitch * Math.PI) / 180) + noise(moving ? 4 : 0.05), 3),
        gyro_x: r(noise(moving ? 90 : 0.4)),
        gyro_y: r(noise(moving ? 90 : 0.4)),
        gyro_z: r(noise(moving ? 60 : 0.3)),
        temperature_c: r(temp + 3.5),
        roll_deg: r(roll),
        pitch_deg: r(pitch),
        yaw_deg: r(yaw),
        errors: 0,
      },
      gps: {
        comm_ok: true,
        fix,
        latitude: fix ? r(pos.lat + (travelling ? 0 : noise(0.000008)), 7) : null,
        longitude: fix ? r(pos.lon + (travelling ? 0 : noise(0.000008)), 7) : null,
        altitude_m: fix ? r(560 + noise(1.5)) : null,
        speed_kmh: fix ? r(travelling ? 17 + noise(2) : Math.abs(noise(0.4))) : null,
        course_deg: fix ? r(travelling ? 32 + noise(3) : 180) : null,
        sats_in_view: fix ? 11 : 3,
        sats_used: fix ? 8 : 0,
        fix_quality: fix ? 1 : 0,
        fix_type: fix ? 3 : 1,
        hdop: fix ? r(1 + noise(0.2)) : null,
        utc: at.toISOString().replace(/\.\d+/, ''),
        age_ms: fix ? 200 : null,
        new_bytes: 2300,
        total_bytes: seq * 2300,
        sentences_ok: seq * 35,
        checksum_fail: Math.floor(seq / 40),
        sentences_fix: fix ? seq * 30 : 0,
        ttff_s: 42,
        fix_lost: fixLost,
      },
    };
  }

  function receiver(extra = {}) {
    return {
      receiver_id: receiverId,
      firmware_version: 'sim-1.0',
      uptime_ms: Date.now() - started,
      wifi_connected: true,
      wifi_rssi_dbm: Math.round(-58 + noise(5)),
      last_http_status: 200,
      failed_uploads: 0,
      queue_size: 0,
      queue_dropped: 0,
      invalid_packets: scenario === 'invalid' ? seq : 0,
      duplicate_packets: 0,
      ...extra,
    };
  }

  return { record, receiver };
}
