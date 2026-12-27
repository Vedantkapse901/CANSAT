import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api.dart';
import 'models.dart';
import 'providers.dart';

const accent = Color(0xFF22D3EE);
const blue = Color(0xFF3B82F6);
const okColor = Color(0xFF34D399);
const warnColor = Color(0xFFFBBF24);
const badColor = Color(0xFFF87171);
const seriesColors = [accent, blue, Color(0xFFA78BFA)];

ThemeData buildTheme(bool dark) {
  final scheme =
      ColorScheme.fromSeed(
        seedColor: blue,
        brightness: dark ? Brightness.dark : Brightness.light,
      ).copyWith(
        primary: dark ? accent : const Color(0xFF0E7490),
        surface: dark ? const Color(0xFF080E1B) : const Color(0xFFF3F5F9),
        surfaceContainerLow: dark ? const Color(0xFF0F1829) : Colors.white,
        surfaceContainer: dark ? const Color(0xFF0F1829) : Colors.white,
      );
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: scheme.surface,
    cardTheme: CardThemeData(
      color: scheme.surfaceContainerLow,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: dark ? const Color(0xFF22324F) : const Color(0xFFD5DDEA),
        ),
      ),
    ),
  );
}

class Panel extends StatelessWidget {
  const Panel({super.key, this.title, required this.child});
  final String? title;
  final Widget child;
  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (title != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Text(
                title!,
                style: Theme.of(context).textTheme.titleSmall,
              ),
            ),
          child,
        ],
      ),
    ),
  );
}

class Pill extends StatelessWidget {
  const Pill(this.text, this.color, {super.key});
  final String text;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
    decoration: BoxDecoration(
      border: Border.all(color: color),
      borderRadius: BorderRadius.circular(20),
    ),
    child: Text(
      text,
      style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w600),
    ),
  );
}

class StatGrid extends StatelessWidget {
  const StatGrid(this.items, {super.key});
  final List<(String, String)> items;
  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final columns = box.maxWidth > 600 ? 4 : 2;
      final width = (box.maxWidth - 8 * (columns - 1)) / columns;
      return Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final (label, value) in items)
            SizedBox(
              width: width,
              child: Panel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(label, style: Theme.of(context).textTheme.labelMedium),
                    const SizedBox(height: 4),
                    FittedBox(
                      child: Text(
                        value,
                        style: const TextStyle(
                          fontSize: 21,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      );
    },
  );
}

class InfoRows extends StatelessWidget {
  const InfoRows(this.items, {super.key});
  final List<(String, Object?)> items;
  @override
  Widget build(BuildContext context) => Column(
    children: [
      for (final (k, v) in items)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  k,
                  style: TextStyle(color: Theme.of(context).hintColor),
                ),
              ),
              Flexible(child: Text('${v ?? '—'}', textAlign: TextAlign.right)),
            ],
          ),
        ),
    ],
  );
}

class Notice extends StatelessWidget {
  const Notice(this.text, {super.key, this.icon = Icons.info_outline});
  final String text;
  final IconData icon;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(20),
    child: Column(
      children: [
        Icon(icon, color: Theme.of(context).hintColor),
        const SizedBox(height: 8),
        Text(text, textAlign: TextAlign.center),
      ],
    ),
  );
}

/// Pull-to-refresh list around one polled request, with loading, error and cached states.
class Polled extends ConsumerWidget {
  const Polled({
    super.key,
    required this.query,
    required this.builder,
    this.header = const [],
  });
  final Query query;
  final List<Widget> Function(BuildContext context, dynamic data) builder;
  final List<Widget> header;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final value = ref.watch(pollProvider(query));
    final reply = value.value;
    final prefs = ref.watch(sessionProvider).prefs;
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(pollProvider(query));
        try {
          await ref.read(pollProvider(query).future);
        } on ApiException {
          // Shown by the error state below.
        }
      },
      child: ListView(
        padding: const EdgeInsets.all(12),
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          ...header,
          if (reply?.cachedAt != null)
            Notice(
              'Offline. Showing cached data from ${formatTime(reply!.cachedAt, prefs.timezone)}.',
              icon: Icons.cloud_off,
            ),
          if (value.hasError)
            Notice('${value.error}', icon: Icons.error_outline),
          if (reply != null)
            ...builder(
              context,
              reply.data,
            ).expand((w) => [w, const SizedBox(height: 10)])
          else if (!value.hasError)
            const Padding(
              padding: EdgeInsets.all(40),
              child: Center(child: CircularProgressIndicator()),
            ),
        ],
      ),
    );
  }
}

/// Screens that need a selected transmitter. [builder] also receives the /telemetry/latest body.
class LatestView extends ConsumerWidget {
  const LatestView({super.key, required this.builder});
  final List<Widget> Function(
    BuildContext context,
    Device device,
    Json status,
    Json? telemetry,
    Prefs prefs,
  )
  builder;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionProvider);
    final device = session.device;
    if (device == null)
      return const Notice('No transmitter is assigned to your account.');
    return Polled(
      query: (
        path: '/telemetry/latest?device_id=${device.id}',
        cache: true,
        every: session.prefs.refresh,
      ),
      builder: (context, data) {
        final body = asJson(data)!;
        final status = asJson(body['device'])!;
        final t = asJson(body['telemetry']);
        return [
          Wrap(
            spacing: 8,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Pill(
                status['online'] == true ? 'Online' : 'Offline',
                status['online'] == true ? okColor : badColor,
              ),
              if (t != null && body['stale'] == true)
                const Pill('Stale reading', warnColor),
              if (device.simulated) const Pill('SIMULATED', accent),
              Text(
                t == null
                    ? 'No telemetry yet'
                    : 'Measured ${formatTime(t['measured_at'], session.prefs.timezone)}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
          ...builder(context, device, status, t, session.prefs),
        ];
      },
    );
  }
}

/// Time series from /telemetry/history points. Gaps (null) break the line.
class SeriesChart extends StatelessWidget {
  const SeriesChart({
    super.key,
    required this.points,
    required this.fields,
    this.timezone = 'Asia/Kolkata',
  });
  final List<dynamic> points;
  final Map<String, String> fields;
  final String timezone;

  @override
  Widget build(BuildContext context) {
    final bars = <LineChartBarData>[];
    var i = 0;
    for (final field in fields.keys) {
      final spots = [
        for (final p in points)
          if (asNum(p[field]) == null)
            FlSpot.nullSpot
          else
            FlSpot(
              DateTime.parse(p['t'] as String).millisecondsSinceEpoch / 1000,
              asNum(p[field])!,
            ),
      ];
      bars.add(
        LineChartBarData(
          spots: spots,
          color: seriesColors[i++ % 3],
          barWidth: 1.8,
          dotData: FlDotData(show: points.length < 3),
        ),
      );
    }
    if (bars.every((b) => b.spots.every((s) => s == FlSpot.nullSpot)))
      return const Notice('No stored data in this range.');
    String label(double s) {
      final full = formatTime(
        DateTime.fromMillisecondsSinceEpoch((s * 1000).round(), isUtc: true),
        timezone,
      );
      return full.substring(6, 11);
    }

    return Column(
      children: [
        Wrap(
          spacing: 12,
          children: [
            for (final (n, name) in fields.values.indexed)
              Text(
                '● $name',
                style: TextStyle(color: seriesColors[n % 3], fontSize: 12),
              ),
          ],
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: 200,
          child: LineChart(
            LineChartData(
              lineBarsData: bars,
              borderData: FlBorderData(show: false),
              gridData: const FlGridData(drawVerticalLine: false),
              lineTouchData: LineTouchData(
                touchTooltipData: LineTouchTooltipData(
                  getTooltipItems: (spots) => [
                    for (final s in spots)
                      LineTooltipItem(
                        '${label(s.x)}  ${s.y.toStringAsFixed(2)}',
                        const TextStyle(color: Colors.white, fontSize: 12),
                      ),
                  ],
                ),
              ),
              titlesData: FlTitlesData(
                topTitles: const AxisTitles(),
                rightTitles: const AxisTitles(),
                leftTitles: const AxisTitles(
                  sideTitles: SideTitles(showTitles: true, reservedSize: 46),
                ),
                bottomTitles: AxisTitles(
                  sideTitles: SideTitles(
                    showTitles: true,
                    reservedSize: 24,
                    getTitlesWidget: (v, meta) => v == meta.min || v == meta.max
                        ? const SizedBox()
                        : SideTitleWidget(
                            meta: meta,
                            child: Text(
                              label(v),
                              style: const TextStyle(fontSize: 10),
                            ),
                          ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// A chart that loads its own history.
class HistoryChart extends ConsumerWidget {
  const HistoryChart({
    super.key,
    required this.deviceId,
    required this.title,
    required this.fields,
    this.range = '15m',
  });
  final int deviceId;
  final String title;
  final Map<String, String> fields;
  final String range;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(sessionProvider).prefs;
    final path =
        '/telemetry/history?device_id=$deviceId&range=$range&points=120&fields=${fields.keys.join(',')}';
    final value = ref.watch(pollProvider((path: path, cache: true, every: 30)));
    final data = asJson(value.value?.data);
    return Panel(
      title: title,
      child: data != null
          ? SeriesChart(
              points: data['points'] as List,
              fields: fields,
              timezone: prefs.timezone,
            )
          : value.hasError
          ? Notice('${value.error}')
          : const SizedBox(
              height: 120,
              child: Center(child: CircularProgressIndicator()),
            ),
    );
  }
}
