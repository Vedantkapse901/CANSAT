import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Production builds: flutter build apk --dart-define=API_URL=https://example.com/api/v1
const defaultApiUrl = String.fromEnvironment(
  'API_URL',
  defaultValue: 'https://telemetry.example.com/api/v1',
);

class ApiException implements Exception {
  ApiException(this.code, this.message, [this.status]);
  final String code;
  final String message;
  final int? status;
  @override
  String toString() => message;
}

/// A response, possibly served from the offline cache.
class Reply {
  Reply(this.data, {this.cachedAt});
  final dynamic data;
  final DateTime? cachedAt;
}

class Api {
  Api({Dio? dio})
    : _dio =
          dio ??
          Dio(
            BaseOptions(
              connectTimeout: const Duration(seconds: 10),
              receiveTimeout: const Duration(seconds: 20),
            ),
          );

  final Dio _dio;
  final _secure = const FlutterSecureStorage();
  String baseUrl = defaultApiUrl;
  String? _access;
  String? _refresh;
  Future<bool>? _refreshing;
  void Function()? onSignedOut;

  Future<bool> restore() async {
    final prefs = await SharedPreferences.getInstance();
    baseUrl = prefs.getString('apiUrl') ?? defaultApiUrl;
    _access = await _secure.read(key: 'access');
    _refresh = await _secure.read(key: 'refresh');
    return _refresh != null;
  }

  Future<void> setBaseUrl(String url) async {
    baseUrl = url.trim().replaceAll(RegExp(r'/+$'), '');
    (await SharedPreferences.getInstance()).setString('apiUrl', baseUrl);
  }

  Future<void> _store(Map data) async {
    _access = data['access_token'] as String;
    _refresh = data['refresh_token'] as String;
    await _secure.write(key: 'access', value: _access);
    await _secure.write(key: 'refresh', value: _refresh);
  }

  Future<void> clear() async {
    _access = _refresh = null;
    await _secure.deleteAll();
    final prefs = await SharedPreferences.getInstance();
    for (final k
        in prefs.getKeys().where((k) => k.startsWith('cache:')).toList()) {
      await prefs.remove(k);
    }
  }

  Future<void> login(String email, String password, String totp) async {
    final data = await _send(
      'POST',
      '/auth/login',
      body: {
        'email': email,
        'password': password,
        'client': 'mobile',
        if (totp.isNotEmpty) 'totp': totp,
      },
      auth: false,
    );
    await clear();
    await _store(data as Map);
  }

  Future<void> logout() async {
    try {
      await send('POST', '/auth/logout');
    } on ApiException {
      // The local sign-out must succeed even when the server is unreachable.
    }
    await clear();
  }

  Future<dynamic> _send(
    String method,
    String path, {
    Object? body,
    bool auth = true,
  }) async {
    try {
      final res = await _dio.request<dynamic>(
        '$baseUrl$path',
        data: body,
        options: Options(
          method: method,
          headers: {
            if (auth && _access != null) 'Authorization': 'Bearer $_access',
          },
        ),
      );
      final json = res.data;
      if (json is! Map || json['ok'] != true)
        throw ApiException(
          'server_error',
          'Unexpected response. Check the server URL.',
        );
      return path.startsWith('/alerts?') ? json : json['data'];
    } on DioException catch (e) {
      final json = e.response?.data;
      if (json is Map && json['error'] is Map) {
        throw ApiException(
          '${json['error']['code']}',
          '${json['error']['message']}',
          e.response?.statusCode,
        );
      }
      throw ApiException(
        e.response == null ? 'offline' : 'server_error',
        e.response == null
            ? 'Cannot reach the server.'
            : 'Server error ${e.response?.statusCode}.',
        e.response?.statusCode,
      );
    }
  }

  Future<bool> _renew() => _refreshing ??= () async {
    try {
      await _store(
        await _send(
              'POST',
              '/auth/refresh',
              body: {'refresh_token': _refresh},
              auth: false,
            )
            as Map,
      );
      return true;
    } on ApiException catch (e) {
      if (e.status == 401) return false;
      rethrow;
    } finally {
      _refreshing = null;
    }
  }();

  Future<dynamic> send(String method, String path, {Object? body}) async {
    try {
      return await _send(method, path, body: body);
    } on ApiException catch (e) {
      if (e.code != 'unauthenticated') rethrow;
      if (_refresh != null && await _renew())
        return _send(method, path, body: body);
      await clear();
      onSignedOut?.call();
      rethrow;
    }
  }

  /// GET with an offline fallback to the last good response.
  Future<Reply> get(String path, {bool cache = false}) async {
    final prefs = await SharedPreferences.getInstance();
    try {
      final data = await send('GET', path);
      if (cache)
        await prefs.setString(
          'cache:$path',
          jsonEncode({'at': DateTime.now().toIso8601String(), 'data': data}),
        );
      return Reply(data);
    } on ApiException catch (e) {
      final saved = prefs.getString('cache:$path');
      if (e.code != 'offline' || saved == null) rethrow;
      final json = jsonDecode(saved) as Map;
      return Reply(
        json['data'],
        cachedAt: DateTime.parse(json['at'] as String),
      );
    }
  }
}
