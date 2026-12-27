import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../models.dart';
import '../providers.dart';
import '../widgets.dart';
import 'home.dart';

class MoreScreen extends ConsumerWidget {
  const MoreScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    Widget item(IconData icon, String label, Widget screen) => ListTile(
      leading: Icon(icon),
      title: Text(label),
      trailing: const Icon(Icons.chevron_right),
      onTap: () => Navigator.push(
        context,
        MaterialPageRoute<void>(builder: (_) => screen),
      ),
    );
    return ListView(
      children: [
        item(Icons.show_chart, 'Historical graphs', const HistoryScreen()),
        item(Icons.notifications_outlined, 'Alerts', const AlertsScreen()),
        item(Icons.cell_tower, 'Diagnostics', const DiagnosticsScreen()),
        item(Icons.sensors, 'Device selection', const DeviceScreen()),
        if (asJson(ref.watch(sessionProvider).me?['user'])?['role'] == 'admin')
          item(Icons.restart_alt, 'Restart devices', const RestartScreen()),
        item(Icons.person_outline, 'Profile', const ProfileScreen()),
        item(Icons.settings_outlined, 'Settings', const SettingsScreen()),
      ],
    );
  }
}

class HistoryScreen extends ConsumerStatefulWidget {
  const HistoryScreen({super.key});
  @override
  ConsumerState<HistoryScreen> createState() => _HistoryState();
}

class _HistoryState extends ConsumerState<HistoryScreen> {
  static const _sensors = {
    'temperature_c': 'Temperature °C',
    'pressure_hpa': 'Pressure hPa',
    'baro_altitude_m': 'Baro altitude m',
    'accel_magnitude': 'Acceleration m/s²',
    'gyro_magnitude': 'Angular velocity °/s',
    'gps_altitude_m': 'GPS altitude m',
    'speed_kmh': 'Speed km/h',
    'sats_used': 'Satellites',
    'rssi_dbm': 'RSSI dBm',
    'snr_db': 'SNR dB',
  };
  String? _range;
  DateTimeRange? _custom;
  String _sensor = 'temperature_c';

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionProvider);
    final device = session.device;
    final range = _range ?? session.prefs.range;
    final window = _custom == null
        ? 'range=$range'
        : 'from=${_custom!.start.toUtc().toIso8601String()}&to=${_custom!.end.add(const Duration(days: 1)).toUtc().toIso8601String()}';
    return Scaffold(
      appBar: AppBar(title: const Text('Historical graphs')),
      body: device == null
          ? const Notice('No device.')
          : Polled(
              query: (
                path:
                    '/telemetry/history?device_id=${device.id}&$window&fields=$_sensor&points=200',
                cache: false,
                every: 30,
              ),
              header: [
                Wrap(
                  spacing: 6,
                  children: [
                    for (final r in ['15m', '1h', '24h', '7d', '30d'])
                      ChoiceChip(
                        label: Text(r),
                        selected: _custom == null && range == r,
                        onSelected: (_) => setState(() {
                          _range = r;
                          _custom = null;
                        }),
                      ),
                    ChoiceChip(
                      label: const Text('Custom'),
                      selected: _custom != null,
                      onSelected: (_) async {
                        final picked = await showDateRangePicker(
                          context: context,
                          firstDate: DateTime(2020),
                          lastDate: DateTime.now(),
                        );
                        if (picked != null && mounted)
                          setState(() => _custom = picked);
                      },
                    ),
                  ],
                ),
                DropdownButton<String>(
                  isExpanded: true,
                  value: _sensor,
                  items: [
                    for (final e in _sensors.entries)
                      DropdownMenuItem(value: e.key, child: Text(e.value)),
                  ],
                  onChanged: (v) => setState(() => _sensor = v!),
                ),
              ],
              builder: (context, data) {
                final points = data['points'] as List;
                final values = [for (final p in points) ?asNum(p[_sensor])];
                return [
                  Panel(
                    child: SeriesChart(
                      points: points,
                      fields: {_sensor: _sensors[_sensor]!},
                      timezone: session.prefs.timezone,
                    ),
                  ),
                  if (values.isNotEmpty)
                    Panel(
                      title: 'Summary of plotted points',
                      child: InfoRows([
                        (
                          'Minimum',
                          values
                              .reduce((a, b) => a < b ? a : b)
                              .toStringAsFixed(2),
                        ),
                        (
                          'Average',
                          (values.reduce((a, b) => a + b) / values.length)
                              .toStringAsFixed(2),
                        ),
                        (
                          'Maximum',
                          values
                              .reduce((a, b) => a > b ? a : b)
                              .toStringAsFixed(2),
                        ),
                      ]),
                    ),
                ];
              },
            ),
    );
  }
}

class AlertsScreen extends ConsumerWidget {
  const AlertsScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(sessionProvider).prefs;
    const Query query = (path: '/alerts?per_page=50', cache: true, every: 10);
    return Scaffold(
      appBar: AppBar(title: const Text('Alerts')),
      body: Polled(
        query: query,
        builder: (context, data) {
          final items = data['data'] as List;
          if (items.isEmpty) return [const Notice('No alerts.')];
          return [
            for (final a in items)
              Panel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      children: [
                        Pill(
                          '${a['severity']}',
                          a['resolved_at'] != null
                              ? Colors.grey
                              : a['severity'] == 'critical'
                              ? badColor
                              : a['severity'] == 'warning'
                              ? warnColor
                              : accent,
                        ),
                        Text(a['resolved_at'] != null ? 'Resolved' : 'Active'),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text('${a['message']}'),
                    Text(
                      formatTime(a['triggered_at'], prefs.timezone),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    if (a['acknowledged_at'] == null)
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton(
                          child: const Text('Acknowledge'),
                          onPressed: () async {
                            final messenger = ScaffoldMessenger.of(context);
                            try {
                              await ref
                                  .read(apiProvider)
                                  .send(
                                    'POST',
                                    '/alerts/${a['id']}/acknowledge',
                                    body: {},
                                  );
                              ref.invalidate(pollProvider(query));
                            } on ApiException catch (e) {
                              messenger.showSnackBar(
                                SnackBar(content: Text(e.message)),
                              );
                            }
                          },
                        ),
                      ),
                  ],
                ),
              ),
          ];
        },
      ),
    );
  }
}

class DiagnosticsScreen extends ConsumerWidget {
  const DiagnosticsScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Diagnostics')),
    body: LatestView(
      builder: (context, device, s, t, p) {
        final r = asJson(s['receiver']);
        return [
          StatGrid([
            ('Received', '${s['packets_received'] ?? '—'}'),
            ('Lost (estimated)', '${s['packets_lost'] ?? '—'}'),
            ('Invalid', '${s['packets_invalid'] ?? '—'}'),
            ('Duplicate', '${s['packets_duplicate'] ?? '—'}'),
          ]),
          HistoryChart(
            deviceId: device.id,
            title: 'RSSI (dBm) and SNR (dB)',
            fields: const {'rssi_dbm': 'RSSI', 'snr_db': 'SNR'},
          ),
          Panel(
            title: 'Transmitter',
            child: InfoRows([
              ('Firmware', s['firmware_version']),
              ('Boot ID', s['boot_id']),
              ('Sequence', s['last_sequence']),
              ('Uptime (s)', t?['tx_uptime_s']),
              ('Interval (ms)', t?['tx_interval_ms']),
              ('Packet size (B)', t?['packet_size']),
              ('Local TX completed', t?['tx_completed']),
              ('Restarts', s['restarts']),
              ('BMP280 errors', t?['bmp_errors']),
              ('MPU6050 errors', t?['mpu_errors']),
            ]),
          ),
          Panel(
            title: 'Receiver and uplink',
            child: r == null
                ? const Notice('No receiver assigned.')
                : InfoRows([
                    ('Receiver', r['device_uid']),
                    ('Last upload', formatTime(r['last_seen_at'], p.timezone)),
                    ('Wi-Fi RSSI (dBm)', r['wifi_rssi_dbm']),
                    ('Uptime (s)', r['rx_uptime_s']),
                    ('Last HTTP status', r['last_http_status']),
                    ('Failed uploads', r['failed_uploads']),
                    ('Queue size', r['queue_size']),
                    ('Dropped', r['queue_dropped']),
                  ]),
          ),
          Panel(
            title: 'GPS diagnostics',
            child: InfoRows([
              ('New bytes', t?['gps_new_bytes']),
              ('Total bytes', t?['gps_total_bytes']),
              ('Valid sentences', t?['gps_sentences_ok']),
              ('Failed checksums', t?['gps_checksum_fail']),
              ('Sentences with fix', t?['gps_sentences_fix']),
              ('Time to first fix (s)', t?['gps_ttff_s']),
              ('Fix lost count', t?['gps_fix_lost']),
            ]),
          ),
        ];
      },
    ),
  );
}

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});
  @override
  ConsumerState<ProfileScreen> createState() => _ProfileState();
}

class _ProfileState extends ConsumerState<ProfileScreen> {
  final _current = TextEditingController();
  final _next = TextEditingController();

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final user = asJson(ref.watch(sessionProvider).me?['user']);
    return Scaffold(
      appBar: AppBar(title: const Text('Profile')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Panel(
            child: InfoRows([
              ('Name', user?['name']),
              ('Email', user?['email']),
              ('Role', user?['role']),
            ]),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _current,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Current password'),
          ),
          TextField(
            controller: _next,
            obscureText: true,
            decoration: const InputDecoration(
              labelText: 'New password (10+ characters)',
            ),
          ),
          const SizedBox(height: 12),
          FilledButton(
            child: const Text('Change password'),
            onPressed: () async {
              final messenger = ScaffoldMessenger.of(context);
              final session = ref.read(sessionProvider.notifier);
              try {
                await ref
                    .read(apiProvider)
                    .send(
                      'POST',
                      '/auth/password',
                      body: {
                        'current_password': _current.text,
                        'new_password': _next.text,
                      },
                    );
                // The server revokes all tokens on a password change.
                messenger.showSnackBar(
                  const SnackBar(
                    content: Text('Password changed. Sign in again.'),
                  ),
                );
                await session.signOut();
              } on ApiException catch (e) {
                messenger.showSnackBar(SnackBar(content: Text(e.message)));
              }
            },
          ),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            icon: const Icon(Icons.logout),
            label: const Text('Sign out'),
            onPressed: () => ref.read(sessionProvider.notifier).signOut(),
          ),
        ],
      ),
    );
  }
}

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = ref.watch(sessionProvider).prefs;
    Future<void> save(Json change) async {
      final messenger = ScaffoldMessenger.of(context);
      try {
        await ref
            .read(apiProvider)
            .send('PUT', '/auth/profile', body: {'preferences': change});
        await ref.read(sessionProvider.notifier).reload();
      } on ApiException catch (e) {
        messenger.showSnackBar(SnackBar(content: Text(e.message)));
      }
    }

    Widget choice<T>(
      String label,
      T value,
      Map<T, String> options,
      String key,
    ) => ListTile(
      title: Text(label),
      trailing: DropdownButton<T>(
        value: options.containsKey(value) ? value : null,
        hint: Text('$value'),
        items: [
          for (final e in options.entries)
            DropdownMenuItem(value: e.key, child: Text(e.value)),
        ],
        onChanged: (v) => save({key: v}),
      ),
    );
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        children: [
          choice('Theme', p.dark ? 'dark' : 'light', const {
            'dark': 'Dark',
            'light': 'Light',
          }, 'theme'),
          choice('Units', p.imperial ? 'imperial' : 'metric', const {
            'metric': 'Metric',
            'imperial': 'Imperial',
          }, 'units'),
          choice('Timezone', p.timezone, const {
            'Asia/Kolkata': 'IST',
            'UTC': 'UTC',
          }, 'timezone'),
          choice('Refresh every', p.refresh, const {
            2: '2 s',
            5: '5 s',
            10: '10 s',
            30: '30 s',
          }, 'refresh_seconds'),
          choice('Default range', p.range, const {
            '15m': '15 min',
            '1h': '1 hour',
            '24h': '24 hours',
            '7d': '7 days',
            '30d': '30 days',
          }, 'default_range'),
          ListTile(
            title: const Text('Server'),
            subtitle: Text(ref.read(apiProvider).baseUrl),
          ),
          const Notice(
            'Alerts appear inside the app. Background push notifications are not implemented.',
          ),
        ],
      ),
    );
  }
}

class RestartScreen extends ConsumerWidget {
  const RestartScreen({super.key});

  Future<void> _restart(BuildContext context, WidgetRef ref, Device d) async {
    final messenger = ScaffoldMessenger.of(context);
    final sure = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text('Restart ${d.name}?'),
        content: const Text(
          'It stops sending for a short time. Keep a CanSat still while it restarts.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Restart'),
          ),
        ],
      ),
    );
    if (sure != true) return;
    String message;
    try {
      await ref
          .read(apiProvider)
          .send('POST', '/admin/devices/${d.id}/reboot', body: {'confirm': true});
      message = 'Restart requested. It should happen within about 30 seconds.';
    } on ApiException catch (e) {
      message = e.message;
    }
    messenger.showSnackBar(SnackBar(content: Text(message)));
  }

  // Transmitters first: the receiver passes their command on before it restarts itself.
  Future<void> _restartAll(
    BuildContext context,
    WidgetRef ref,
    List<Device> devices,
  ) async {
    final messenger = ScaffoldMessenger.of(context);
    final sure = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Restart both boards?'),
        content: const Text(
          'They stop sending for a short time. Keep the CanSat still while it restarts.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Restart'),
          ),
        ],
      ),
    );
    if (sure != true) return;
    String message;
    try {
      for (final d in [
        ...devices.where((d) => d.isTransmitter),
        ...devices.where((d) => !d.isTransmitter),
      ]) {
        await ref
            .read(apiProvider)
            .send('POST', '/admin/devices/${d.id}/reboot', body: {'confirm': true});
      }
      message = 'Restart requested for both boards. Allow up to 30 seconds.';
    } on ApiException catch (e) {
      message = e.message;
    }
    messenger.showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final devices = ref.watch(sessionProvider).devices;
    final real = devices.where((d) => !d.simulated).toList();
    return Scaffold(
      appBar: AppBar(title: const Text('Restart devices')),
      body: ListView(
        children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: FilledButton.icon(
              icon: const Icon(Icons.restart_alt),
              label: const Text('Restart both boards'),
              onPressed: real.isEmpty
                  ? null
                  : () => _restartAll(context, ref, real),
            ),
          ),
          for (final d in real)
            ListTile(
              title: Text(d.name),
              subtitle: Text('${d.uid} · ${d.online ? 'online' : 'offline'}'),
              trailing: OutlinedButton(
                onPressed: () => _restart(context, ref, d),
                child: const Text('Restart'),
              ),
            ),
        ],
      ),
    );
  }
}
