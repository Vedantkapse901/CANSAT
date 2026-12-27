import { useState } from 'react';
import { api } from '../lib/api';
import { duration, fmt, time, useApp, usePoll } from '../lib/app';
import type { Status, Telemetry } from '../lib/types';
import { LineGraph } from '../components/Chart';
import { Card, Empty, ErrorBox, Loading, RangePicker, Rows, Stat } from '../components/ui';
import { DevicePage } from './common';

interface Diag {
  status: Status; latest: Telemetry | null;
  link: { t: string; rssi_dbm: number | null; snr_db: number | null; received: number; lost: number }[];
  restarts: { at: string; boot_id: number }[];
}

function View({ id }: { id: number }) {
  const p = useApp().me.preferences;
  const [range, setRange] = useState('1h');
  const q = usePoll(() => api.get<Diag>(`/devices/${id}/diagnostics?range=${range}`), [id, range], Math.max(5, p.refresh_seconds));
  if (q.loading) return <Loading />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const { status: s, latest: t, link, restarts } = q.data;
  const r = s.receiver;
  return (
    <>
      <ErrorBox error={q.error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Received" value={s.packets_received ?? '—'} />
        <Stat label="Lost (estimated)" value={s.packets_lost ?? '—'} />
        <Stat label="Invalid" value={s.packets_invalid ?? '—'} />
        <Stat label="Duplicate" value={s.packets_duplicate ?? '—'} />
        <Stat label="Reception" value={s.reception_percent == null ? '—' : `${s.reception_percent}%`} />
      </div>
      <RangePicker value={range} onChange={setRange} />
      <Card title="RSSI and SNR"><LineGraph zoom units={['dBm', 'dB']} series={[
        { name: 'RSSI', data: link.map((x) => [x.t, x.rssi_dbm]) }, { name: 'SNR', data: link.map((x) => [x.t, x.snr_db]), axis: 1 }]} /></Card>
      <Card title="Packets per interval"><LineGraph units={['packets']} series={[
        { name: 'Received', data: link.map((x) => [x.t, x.received]) }, { name: 'Lost', data: link.map((x) => [x.t, x.lost]) }]} /></Card>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Transmitter">
          <Rows items={[
            ['Device ID', s.device_uid], ['Firmware', s.firmware_version ?? '—'], ['Protocol version', t?.protocol_version ?? '—'],
            ['Boot ID', s.boot_id ?? '—'], ['Sequence', s.last_sequence ?? '—'], ['Uptime', duration(t?.tx_uptime_s)],
            ['Transmit interval', t?.tx_interval_ms == null ? '—' : `${t.tx_interval_ms} ms`], ['Packet size', t?.packet_size == null ? '—' : `${t.packet_size} B`],
            ['Local TX completed', t?.tx_completed ?? '—'], ['BMP280 errors', t?.bmp_errors ?? '—'], ['MPU6050 errors', t?.mpu_errors ?? '—']]} />
          <p className="mt-2 text-xs text-muted">"Local TX completed" means the radio finished sending. Only received packets above confirm delivery.</p>
        </Card>
        <Card title="Receiver and uplink">
          {r ? <Rows items={[
            ['Receiver', r.device_uid], ['Server contact', r.online ? 'Connected' : 'Not reporting'], ['Last upload', time(r.last_seen_at, p)],
            ['Wi-Fi', r.wifi_connected == null ? '—' : r.wifi_connected ? 'Connected' : 'Disconnected'], ['Wi-Fi RSSI', fmt(r.wifi_rssi_dbm, 'dbm', p)],
            ['Uptime', duration(r.rx_uptime_s)], ['Firmware', r.firmware_version ?? '—'], ['Last HTTP status', r.last_http_status ?? '—'],
            ['Failed uploads', r.failed_uploads ?? '—'], ['Queue size', r.queue_size ?? '—'], ['Dropped from queue', r.queue_dropped ?? '—'],
            ['Bad radio packets', r.rx_invalid_packets ?? '—'], ['Radio duplicates', r.rx_duplicate_packets ?? '—']]} />
            : <Empty>No receiver assigned.</Empty>}
        </Card>
        <Card title="GPS diagnostics">
          <Rows items={[
            ['New bytes', t?.gps_new_bytes ?? '—'], ['Total bytes', t?.gps_total_bytes ?? '—'], ['Valid sentences', t?.gps_sentences_ok ?? '—'],
            ['Failed checksums', t?.gps_checksum_fail ?? '—'], ['Sentences with fix', t?.gps_sentences_fix ?? '—'],
            ['Time to first fix', t?.gps_ttff_s == null ? '—' : `${t.gps_ttff_s} s`], ['Fix lost count', t?.gps_fix_lost ?? '—'],
            ['Since last packet', duration(s.age_seconds)], ['LoRa link', s.online ? 'Receiving' : 'No recent packets']]} />
        </Card>
      </div>
      <Card title={`Transmitter restarts (${s.restarts ?? 0} total)`}>
        {restarts.length ? <Rows items={restarts.map((x) => [time(x.at, p), `new boot ID ${x.boot_id}`])} /> : <p className="text-sm text-muted">None in this range.</p>}
      </Card>
    </>
  );
}
export default function Diagnostics() { return <DevicePage title="LoRa and system diagnostics">{(id) => <View id={id} />}</DevicePage>; }
