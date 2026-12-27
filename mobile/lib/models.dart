/// Field names follow TELEMETRY_SCHEMA.md. Missing values stay null, never zero.
typedef Json = Map<String, dynamic>;

Json? asJson(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : null;
double? asNum(dynamic v) => v is num ? v.toDouble() : null;

class Device {
  Device(this.json);
  final Json json;
  int get id => json['id'] as int;
  String get uid => json['device_uid'] as String;
  String get name => json['name'] as String;
  bool get isTransmitter => json['type'] == 'transmitter';
  bool get online => json['online'] == true;
  bool get simulated => json['is_demo'] == true;
}

class Prefs {
  const Prefs({
    this.imperial = false,
    this.timezone = 'Asia/Kolkata',
    this.dark = true,
    this.refresh = 5,
    this.range = '1h',
  });
  factory Prefs.from(Json j) => Prefs(
    imperial: j['units'] == 'imperial',
    timezone: j['timezone'] as String? ?? 'Asia/Kolkata',
    dark: j['theme'] != 'light',
    refresh: j['refresh_seconds'] as int? ?? 5,
    range: j['default_range'] as String? ?? '1h',
  );
  final bool imperial;
  final String timezone;
  final bool dark;
  final int refresh;
  final String range;
}

enum Kind { temp, pressure, alt, speed, accel, gyro, deg, dbm, db, plain }

String fmt(dynamic value, Kind kind, Prefs p) {
  final v = asNum(value);
  if (v == null) return '—';
  final imp = p.imperial;
  return switch (kind) {
    Kind.temp =>
      imp
          ? '${(v * 1.8 + 32).toStringAsFixed(1)} °F'
          : '${v.toStringAsFixed(1)} °C',
    Kind.pressure =>
      imp
          ? '${(v * 0.02953).toStringAsFixed(2)} inHg'
          : '${v.toStringAsFixed(1)} hPa',
    Kind.alt =>
      imp
          ? '${(v * 3.28084).toStringAsFixed(1)} ft'
          : '${v.toStringAsFixed(1)} m',
    Kind.speed =>
      imp
          ? '${(v * 0.621371).toStringAsFixed(1)} mph'
          : '${v.toStringAsFixed(1)} km/h',
    Kind.accel => '${v.toStringAsFixed(2)} m/s²',
    Kind.gyro => '${v.toStringAsFixed(1)} °/s',
    Kind.deg => '${v.toStringAsFixed(1)}°',
    Kind.dbm => '${v.toStringAsFixed(0)} dBm',
    Kind.db => '${v.toStringAsFixed(1)} dB',
    Kind.plain => value is int ? '$value' : v.toStringAsFixed(2),
  };
}

/// Dart has no timezone database: IST and UTC are exact, anything else uses the phone's zone.
String formatTime(dynamic iso, String timezone) {
  final parsed = iso is DateTime ? iso : DateTime.tryParse('${iso ?? ''}');
  if (parsed == null) return '—';
  final t = switch (timezone) {
    'UTC' => parsed.toUtc(),
    'Asia/Kolkata' => parsed.toUtc().add(const Duration(hours: 5, minutes: 30)),
    _ => parsed.toLocal(),
  };
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(t.day)}/${two(t.month)} ${two(t.hour)}:${two(t.minute)}:${two(t.second)}';
}
