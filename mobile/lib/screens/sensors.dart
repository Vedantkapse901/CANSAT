import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../models.dart';
import '../widgets.dart';

Widget _health(String name, dynamic ok) => Pill(
  '$name ${ok == null
      ? 'unknown'
      : ok == true
      ? 'OK'
      : 'failed'}',
  ok == null
      ? Colors.grey
      : ok == true
      ? okColor
      : badColor,
);

class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key});
  @override
  Widget build(BuildContext context) => LatestView(
    builder: (context, device, status, t, p) => [
      StatGrid([
        ('Temperature', fmt(t?['temperature_c'], Kind.temp, p)),
        ('Pressure', fmt(t?['pressure_hpa'], Kind.pressure, p)),
        ('Baro altitude', fmt(t?['baro_altitude_m'], Kind.alt, p)),
        ('GPS altitude', fmt(t?['gps_altitude_m'], Kind.alt, p)),
        ('GPS speed', fmt(t?['speed_kmh'], Kind.speed, p)),
        ('Acceleration', fmt(t?['accel_magnitude'], Kind.accel, p)),
        ('LoRa RSSI', fmt(t?['rssi_dbm'], Kind.dbm, p)),
        ('LoRa SNR', fmt(t?['snr_db'], Kind.db, p)),
        (
          'Reception',
          status['reception_percent'] == null
              ? '—'
              : '${status['reception_percent']}%',
        ),
        (
          'GPS fix',
          t?['gps_fix'] == null
              ? '—'
              : t!['gps_fix'] == true
              ? 'Fix'
              : 'No fix',
        ),
        ('Satellites', '${t?['sats_used'] ?? '—'}'),
        ('Motion', '${t?['motion_status'] ?? '—'}'),
      ]),
      Panel(
        title: 'Sensor health',
        child: Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            _health('BMP280', t?['bmp_ok']),
            _health('MPU6050', t?['mpu_ok']),
            _health('GPS link', t?['gps_comm_ok']),
          ],
        ),
      ),
      HistoryChart(
        deviceId: device.id,
        title: 'Temperature, last 15 minutes',
        fields: const {'temperature_c': 'Temperature °C'},
      ),
    ],
  );
}

class EnvironmentScreen extends StatelessWidget {
  const EnvironmentScreen({super.key});
  @override
  Widget build(BuildContext context) => LatestView(
    builder: (context, device, status, t, p) => [
      StatGrid([
        ('Temperature', fmt(t?['temperature_c'], Kind.temp, p)),
        ('Pressure', fmt(t?['pressure_hpa'], Kind.pressure, p)),
        ('Baro altitude', fmt(t?['baro_altitude_m'], Kind.alt, p)),
        ('Sea-level reference', fmt(t?['sea_level_hpa'], Kind.pressure, p)),
      ]),
      Panel(
        title: 'Sensor health',
        child: Wrap(children: [_health('BMP280', t?['bmp_ok'])]),
      ),
      HistoryChart(
        deviceId: device.id,
        range: p.range,
        title: 'Temperature (${p.range})',
        fields: const {'temperature_c': '°C'},
      ),
      HistoryChart(
        deviceId: device.id,
        range: p.range,
        title: 'Pressure (${p.range})',
        fields: const {'pressure_hpa': 'hPa'},
      ),
      HistoryChart(
        deviceId: device.id,
        range: p.range,
        title: 'Barometric altitude (${p.range})',
        fields: const {'baro_altitude_m': 'm'},
      ),
    ],
  );
}

class MotionScreen extends StatelessWidget {
  const MotionScreen({super.key});
  @override
  Widget build(BuildContext context) => LatestView(
    builder: (context, device, status, t, p) => [
      Panel(
        title: 'Orientation',
        child: Column(
          children: [
            SizedBox(
              height: 200,
              child: CustomPaint(
                size: Size.infinite,
                painter: BoxPainter(
                  asNum(t?['roll_deg']),
                  asNum(t?['pitch_deg']),
                  asNum(t?['yaw_deg']),
                  Theme.of(context).colorScheme.onSurface,
                ),
              ),
            ),
            Text(
              'Yaw is relative to power-on and drifts. There is no magnetometer, so this is not a compass heading.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
      StatGrid([
        ('Acceleration', fmt(t?['accel_magnitude'], Kind.accel, p)),
        ('Angular velocity', fmt(t?['gyro_magnitude'], Kind.gyro, p)),
        ('Motion', '${t?['motion_status'] ?? '—'}'),
        (
          'Calibration',
          t?['calibrated'] == null
              ? '—'
              : t!['calibrated'] == true
              ? 'Calibrated'
              : 'Not calibrated',
        ),
      ]),
      Panel(
        title: 'Latest sample',
        child: InfoRows([
          for (final a in ['x', 'y', 'z'])
            ('Accel ${a.toUpperCase()}', fmt(t?['accel_$a'], Kind.accel, p)),
          for (final a in ['x', 'y', 'z'])
            ('Gyro ${a.toUpperCase()}', fmt(t?['gyro_$a'], Kind.gyro, p)),
          ('Roll', fmt(t?['roll_deg'], Kind.deg, p)),
          ('Pitch', fmt(t?['pitch_deg'], Kind.deg, p)),
          ('Yaw (relative)', fmt(t?['yaw_deg'], Kind.deg, p)),
          ('MPU temperature', fmt(t?['mpu_temperature_c'], Kind.temp, p)),
        ]),
      ),
      HistoryChart(
        deviceId: device.id,
        title: 'Accelerometer',
        fields: const {'accel_x': 'X', 'accel_y': 'Y', 'accel_z': 'Z'},
      ),
      HistoryChart(
        deviceId: device.id,
        title: 'Gyroscope',
        fields: const {'gyro_x': 'X', 'gyro_y': 'Y', 'gyro_z': 'Z'},
      ),
    ],
  );
}

/// Neutral box rotated by firmware-fused roll, pitch and relative yaw.
class BoxPainter extends CustomPainter {
  BoxPainter(this.roll, this.pitch, this.yaw, this.edge);
  final double? roll, pitch, yaw;
  final Color edge;

  /// Returns (screen right, screen up, towards viewer).
  (double, double, double) _rotate(double x, double y, double z) {
    double rad(double? d) => (d ?? 0) * math.pi / 180;
    final r = rad(roll), p = rad(pitch), h = rad(yaw);
    // Body to world: roll (X), then pitch (Y), then yaw (Z); Z is up.
    final y1 = y * math.cos(r) - z * math.sin(r),
        z1 = y * math.sin(r) + z * math.cos(r);
    final x2 = x * math.cos(p) + z1 * math.sin(p),
        z2 = -x * math.sin(p) + z1 * math.cos(p);
    final x3 = x2 * math.cos(h) - y1 * math.sin(h),
        y3 = x2 * math.sin(h) + y1 * math.cos(h);
    // Camera turned 35° and tilted 28°.
    const a = 35 * math.pi / 180, e = 28 * math.pi / 180;
    final cx = x3 * math.cos(a) - y3 * math.sin(a),
        cy = x3 * math.sin(a) + y3 * math.cos(a);
    return (
      cx,
      z2 * math.cos(e) + cy * math.sin(e),
      z2 * math.sin(e) - cy * math.cos(e),
    );
  }

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.height / 3.4;
    final v = [
      for (var i = 0; i < 8; i++)
        _rotate(
          i & 1 == 0 ? -1.2 : 1.2,
          i & 2 == 0 ? -0.8 : 0.8,
          i & 4 == 0 ? -0.4 : 0.4,
        ),
    ];
    Offset at((double, double, double) q) =>
        Offset(size.width / 2 + q.$1 * s, size.height / 2 - q.$2 * s);
    const faces = [
      ([4, 5, 7, 6], accent),
      ([0, 1, 3, 2], Color(0xFF334155)),
      ([1, 3, 7, 5], blue),
      ([0, 2, 6, 4], Color(0xFF1E3A8A)),
      ([2, 3, 7, 6], Color(0xFF0E7490)),
      ([0, 1, 5, 4], Color(0xFF64748B)),
    ];
    double depth(List<int> f) => f.fold(0.0, (sum, i) => sum + v[i].$3);
    // Painter's algorithm: farthest face first.
    final ordered = [...faces]
      ..sort((a, b) => depth(a.$1).compareTo(depth(b.$1)));
    for (final (corners, color) in ordered) {
      final path = Path()
        ..addPolygon([for (final i in corners) at(v[i])], true);
      canvas.drawPath(
        path,
        Paint()..color = roll == null ? Colors.grey.shade700 : color,
      );
      canvas.drawPath(
        path,
        Paint()
          ..style = PaintingStyle.stroke
          ..color = edge.withValues(alpha: 0.6),
      );
    }
  }

  @override
  bool shouldRepaint(BoxPainter old) =>
      old.roll != roll ||
      old.pitch != pitch ||
      old.yaw != yaw ||
      old.edge != edge;
}
