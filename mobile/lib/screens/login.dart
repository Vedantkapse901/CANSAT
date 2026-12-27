import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api.dart';
import '../providers.dart';
import '../widgets.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});
  @override
  ConsumerState<LoginScreen> createState() => _LoginState();
}

class _LoginState extends ConsumerState<LoginScreen> {
  final _form = GlobalKey<FormState>();
  late final _url = TextEditingController(text: ref.read(apiProvider).baseUrl);
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _totp = TextEditingController();
  bool _show = false, _busy = false, _needCode = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_url, _email, _password, _totp]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final api = ref.read(apiProvider);
    try {
      await api.setBaseUrl(_url.text);
      await api.login(_email.text.trim(), _password.text, _totp.text.trim());
      await ref.read(sessionProvider.notifier).reload();
    } on ApiException catch (e) {
      if (mounted)
        setState(() {
          _error = e.message;
          _needCode = _needCode || e.code == 'totp_required';
        });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final error = _error ?? ref.watch(sessionProvider).error;
    String? required(String? v) => (v ?? '').trim().isEmpty ? 'Required' : null;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _form,
                child: AutofillGroup(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Icon(
                        Icons.monitor_heart_outlined,
                        size: 56,
                        color: accent,
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'Telemetry Control Center',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 24),
                      if (error != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Text(
                            error,
                            style: const TextStyle(color: badColor),
                          ),
                        ),
                      TextFormField(
                        controller: _url,
                        keyboardType: TextInputType.url,
                        decoration: const InputDecoration(
                          labelText: 'Server API URL',
                          border: OutlineInputBorder(),
                        ),
                        // Release builds refuse plain HTTP so credentials are never sent unencrypted.
                        validator: (v) =>
                            (v ?? '').startsWith('https://') ||
                                (!kReleaseMode &&
                                    (v ?? '').startsWith('http://'))
                            ? null
                            : 'Must start with https://',
                      ),
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: _email,
                        keyboardType: TextInputType.emailAddress,
                        autofillHints: const [AutofillHints.username],
                        decoration: const InputDecoration(
                          labelText: 'Email',
                          border: OutlineInputBorder(),
                        ),
                        validator: required,
                      ),
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: _password,
                        obscureText: !_show,
                        autofillHints: const [AutofillHints.password],
                        validator: required,
                        onFieldSubmitted: (_) => _submit(),
                        decoration: InputDecoration(
                          labelText: 'Password',
                          border: const OutlineInputBorder(),
                          suffixIcon: IconButton(
                            tooltip: _show ? 'Hide password' : 'Show password',
                            icon: Icon(
                              _show ? Icons.visibility_off : Icons.visibility,
                            ),
                            onPressed: () => setState(() => _show = !_show),
                          ),
                        ),
                      ),
                      if (_needCode) ...[
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _totp,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: 'Authentication code',
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ],
                      const SizedBox(height: 18),
                      FilledButton(
                        onPressed: _busy ? null : _submit,
                        child: Text(_busy ? 'Signing in…' : 'Sign in'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
