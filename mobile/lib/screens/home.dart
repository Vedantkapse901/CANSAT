import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../providers.dart';
import '../widgets.dart';
import 'gps.dart';
import 'more.dart';
import 'sensors.dart';

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});
  @override
  ConsumerState<HomeScreen> createState() => _HomeState();
}

class _HomeState extends ConsumerState<HomeScreen> {
  int _tab = 0;
  static const _titles = [
    'Mission control',
    'Environment',
    'Motion',
    'GPS tracking',
    'More',
  ];

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionProvider);
    return Scaffold(
      appBar: AppBar(
        title: Text(_titles[_tab]),
        actions: [if (session.device != null) const DeviceButton()],
      ),
      // Only the visible tab is built, so only its requests are polled.
      body: switch (_tab) {
        0 => const DashboardScreen(),
        1 => const EnvironmentScreen(),
        2 => const MotionScreen(),
        3 => const GpsScreen(),
        _ => const MoreScreen(),
      },
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            label: 'Dashboard',
          ),
          NavigationDestination(
            icon: Icon(Icons.thermostat),
            label: 'Environment',
          ),
          NavigationDestination(
            icon: Icon(Icons.threed_rotation),
            label: 'Motion',
          ),
          NavigationDestination(icon: Icon(Icons.place_outlined), label: 'GPS'),
          NavigationDestination(icon: Icon(Icons.menu), label: 'More'),
        ],
      ),
    );
  }
}

class DeviceButton extends ConsumerWidget {
  const DeviceButton({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionProvider);
    return TextButton.icon(
      icon: const Icon(Icons.sensors, size: 18),
      label: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 140),
        child: Text(
          session.device?.name ?? '',
          overflow: TextOverflow.ellipsis,
        ),
      ),
      onPressed: () => Navigator.push(
        context,
        MaterialPageRoute<void>(builder: (_) => const DeviceScreen()),
      ),
    );
  }
}

class DeviceScreen extends ConsumerWidget {
  const DeviceScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Select device')),
      body: RefreshIndicator(
        onRefresh: () => ref.read(sessionProvider.notifier).reload(),
        child: ListView(
          children: [
            for (final d in session.transmitters)
              ListTile(
                leading: Icon(
                  Icons.circle,
                  size: 14,
                  color: d.online ? okColor : badColor,
                ),
                title: Text(d.name),
                subtitle: Text(
                  '${d.uid}${d.simulated ? ' · SIMULATED' : ''} · ${d.online ? 'online' : 'offline'}',
                ),
                trailing: d.id == session.device?.id
                    ? const Icon(Icons.check)
                    : null,
                onTap: () {
                  ref.read(sessionProvider.notifier).select(d.id);
                  Navigator.pop(context);
                },
              ),
          ],
        ),
      ),
    );
  }
}
