import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models.dart';
import '../providers.dart';
import '../widgets.dart';

class GpsScreen extends ConsumerWidget {
  const GpsScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => LatestView(
    builder: (context, device, status, t, p) {
      final last = asJson(status['last_valid_location']);
      final current = t?['gps_fix'] == true && asNum(t?['latitude']) != null;
      final lat = asNum(current ? t!['latitude'] : last?['latitude']);
      final lon = asNum(current ? t!['longitude'] : last?['longitude']);
      return [
        Wrap(
          spacing: 8,
          children: [
            current
                ? const Pill('Live fix', okColor)
                : const Pill('No current fix', warnColor),
          ],
        ),
        RouteMap(
          deviceId: device.id,
          range: p.range,
          position: lat == null || lon == null ? null : LatLng(lat, lon),
          stale: !current,
        ),
        if (lat != null && lon != null)
          FilledButton.tonalIcon(
            icon: const Icon(Icons.open_in_new),
            label: Text(
              current ? 'Open in Google Maps' : 'Open last known position',
            ),
            onPressed: () => launchUrl(
              Uri.parse('https://www.google.com/maps?q=$lat,$lon'),
              mode: LaunchMode.externalApplication,
            ),
          ),
        Panel(
          title: 'Current reading',
          child: InfoRows([
            ('Latitude', asNum(t?['latitude'])?.toStringAsFixed(6)),
            ('Longitude', asNum(t?['longitude'])?.toStringAsFixed(6)),
            ('GPS altitude', fmt(t?['gps_altitude_m'], Kind.alt, p)),
            ('Ground speed', fmt(t?['speed_kmh'], Kind.speed, p)),
            ('Course', fmt(t?['course_deg'], Kind.deg, p)),
            ('UTC', formatTime(t?['gps_utc'], 'UTC')),
            ('IST', formatTime(t?['gps_utc'], 'Asia/Kolkata')),
            (
              'Satellites used / in view',
              '${t?['sats_used'] ?? '—'} / ${t?['sats_in_view'] ?? '—'}',
            ),
            (
              'Fix quality / type',
              '${t?['fix_quality'] ?? '—'} / ${t?['fix_type'] ?? '—'}',
            ),
            ('HDOP', t?['hdop']),
            ('Last valid fix', formatTime(last?['at'], p.timezone)),
          ]),
        ),
      ];
    },
  );
}

class RouteMap extends ConsumerWidget {
  const RouteMap({
    super.key,
    required this.deviceId,
    required this.range,
    required this.position,
    required this.stale,
  });
  final int deviceId;
  final String range;
  final LatLng? position;
  final bool stale;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final settings = ref.watch(sessionProvider).settings;
    final data = asJson(
      ref
          .watch(
            pollProvider((
              path: '/devices/$deviceId/gps/history?range=$range',
              cache: true,
              every: 20,
            )),
          )
          .value
          ?.data,
    );
    final route = [
      for (final p in (data?['points'] as List? ?? []))
        LatLng(asNum(p['latitude'])!, asNum(p['longitude'])!),
    ];
    final centre = position ?? (route.isEmpty ? null : route.last);
    if (centre == null)
      return const Panel(
        child: Notice('No GPS position available.', icon: Icons.location_off),
      );
    Marker dot(LatLng at, Color color) => Marker(
      point: at,
      width: 18,
      height: 18,
      child: Container(
        decoration: BoxDecoration(
          color: color,
          shape: BoxShape.circle,
          border: Border.all(color: Colors.white, width: 2),
        ),
      ),
    );
    return Column(
      children: [
        SizedBox(
          height: 320,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(12),
            child: FlutterMap(
              key: ValueKey(deviceId),
              options: MapOptions(
                initialCenter: centre,
                initialZoom: 15,
                // Let the surrounding list keep scrolling with one finger.
                interactionOptions: const InteractionOptions(
                  flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
                ),
              ),
              children: [
                TileLayer(
                  urlTemplate:
                      settings['map_tile_url'] as String? ??
                      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                  userAgentPackageName: 'com.cansat.telemetry_control_center',
                ),
                if (route.length > 1)
                  PolylineLayer(
                    polylines: [
                      Polyline(points: route, color: blue, strokeWidth: 3),
                    ],
                  ),
                MarkerLayer(
                  markers: [
                    if (route.length > 1) ...[
                      dot(route.first, okColor),
                      dot(route.last, badColor),
                    ],
                    if (position != null)
                      dot(position!, stale ? Colors.grey : accent),
                  ],
                ),
                SimpleAttributionWidget(
                  source: Text(
                    settings['map_attribution'] as String? ??
                        '© OpenStreetMap contributors',
                  ),
                ),
              ],
            ),
          ),
        ),
        if (data != null)
          Text(
            'Distance in last $range: ${((asNum(data['distance_m']) ?? 0) / 1000).toStringAsFixed(2)} km',
          ),
      ],
    );
  }
}
