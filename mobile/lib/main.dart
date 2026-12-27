import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'providers.dart';
import 'screens/home.dart';
import 'screens/login.dart';
import 'widgets.dart';

void main() => runApp(const ProviderScope(child: TelemetryApp()));

class TelemetryApp extends ConsumerStatefulWidget {
  const TelemetryApp({super.key});
  @override
  ConsumerState<TelemetryApp> createState() => _AppState();
}

class _AppState extends ConsumerState<TelemetryApp> {
  late final AppLifecycleListener _lifecycle;
  final _navigator = GlobalKey<NavigatorState>();

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(
      onHide: () => ref.read(foregroundProvider.notifier).set(false),
      onShow: () => ref.read(foregroundProvider.notifier).set(true),
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionProvider);
    // Close pushed screens when the session ends so none stays visible behind the login.
    ref.listen(sessionProvider.select((s) => s.signedIn), (before, now) {
      if (!now) _navigator.currentState?.popUntil((r) => r.isFirst);
    });
    return MaterialApp(
      navigatorKey: _navigator,
      title: session.appName,
      debugShowCheckedModeBanner: false,
      theme: buildTheme(session.prefs.dark),
      home: session.loading
          ? const SplashScreen()
          : session.signedIn
          ? const HomeScreen()
          : const LoginScreen(),
    );
  }
}

class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});
  @override
  Widget build(BuildContext context) => const Scaffold(
    body: Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.monitor_heart_outlined, size: 64, color: accent),
          SizedBox(height: 16),
          Text('Telemetry Control Center'),
          SizedBox(height: 24),
          CircularProgressIndicator(),
        ],
      ),
    ),
  );
}
