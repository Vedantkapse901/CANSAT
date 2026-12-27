import 'package:flutter_test/flutter_test.dart';
import 'package:telemetry_control_center/models.dart';

void main() {
  test('missing measurements are shown as a dash, never zero', () {
    expect(fmt(null, Kind.temp, const Prefs()), '—');
    expect(fmt(0, Kind.temp, const Prefs()), '0.0 °C');
  });

  test('unit conversion', () {
    expect(fmt(100, Kind.temp, const Prefs(imperial: true)), '212.0 °F');
    expect(fmt(10, Kind.speed, const Prefs()), '10.0 km/h');
  });

  test('UTC timestamps are presented in IST', () {
    expect(
      formatTime('2026-12-27T20:00:00Z', 'Asia/Kolkata'),
      '28/12 01:30:00',
    );
    expect(formatTime(null, 'UTC'), '—');
  });

  test('preferences fall back to safe defaults', () {
    final p = Prefs.from({'units': 'imperial'});
    expect(p.imperial, isTrue);
    expect(p.refresh, 5);
    expect(p.dark, isTrue);
  });
}
