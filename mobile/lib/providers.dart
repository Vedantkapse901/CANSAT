import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api.dart';
import 'models.dart';

final apiProvider = Provider<Api>((ref) => Api());

class Session {
  const Session({
    this.loading = true,
    this.me,
    this.devices = const [],
    this.selected,
    this.error,
    this.cachedAt,
  });
  final bool loading;
  final Json? me;
  final List<Device> devices;
  final int? selected;
  final String? error;
  final DateTime? cachedAt;

  bool get signedIn => me != null;
  Prefs get prefs =>
      me == null ? const Prefs() : Prefs.from(asJson(me!['preferences'])!);
  Json get settings => asJson(me?['settings']) ?? {};
  String get appName =>
      settings['app_name'] as String? ?? 'Telemetry Control Center';
  List<Device> get transmitters =>
      devices.where((d) => d.isTransmitter).toList();
  Device? get device {
    final tx = transmitters;
    for (final d in tx) {
      if (d.id == selected) return d;
    }
    return tx.isEmpty ? null : tx.first;
  }
}

class SessionNotifier extends Notifier<Session> {
  Api get _api => ref.read(apiProvider);

  @override
  Session build() {
    _api.onSignedOut = () => state = const Session(
      loading: false,
      error: 'Your session expired. Sign in again.',
    );
    Future.microtask(start);
    return const Session();
  }

  Future<void> start() async {
    if (await _api.restore()) {
      await reload();
    } else {
      state = const Session(loading: false);
    }
  }

  Future<void> reload() async {
    try {
      final me = await _api.get('/auth/me', cache: true);
      final devices = await _api.get('/devices', cache: true);
      state = Session(
        loading: false,
        me: asJson(me.data),
        devices: [for (final d in devices.data as List) Device(asJson(d)!)],
        selected: state.selected,
        cachedAt: me.cachedAt,
      );
    } on ApiException catch (e) {
      state = Session(loading: false, error: e.message);
    }
  }

  void select(int id) => state = Session(
    loading: false,
    me: state.me,
    devices: state.devices,
    selected: id,
    cachedAt: state.cachedAt,
  );

  Future<void> signOut() async {
    await _api.logout();
    state = const Session(loading: false);
  }
}

final sessionProvider = NotifierProvider<SessionNotifier, Session>(
  SessionNotifier.new,
);

/// False while the app is in the background, which stops all polling.
class Foreground extends Notifier<bool> {
  @override
  bool build() => true;
  void set(bool value) => state = value;
}

final foregroundProvider = NotifierProvider<Foreground, bool>(Foreground.new);

typedef Query = ({String path, bool cache, int? every});

/// Fetches, then refetches every [Query.every] seconds while a screen is watching.
final pollProvider = StreamProvider.autoDispose.family<Reply, Query>((
  ref,
  q,
) async* {
  final api = ref.watch(apiProvider);
  final active = ref.watch(foregroundProvider);
  var alive = true;
  ref.onDispose(() => alive = false);
  if (!active) return;
  while (alive) {
    yield await api.get(q.path, cache: q.cache);
    if (q.every == null) return;
    await Future<void>.delayed(Duration(seconds: q.every!));
  }
}, retry: (count, error) => Duration(seconds: count < 4 ? 5 : 20));
