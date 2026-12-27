# Security Checklist

Implemented (T = covered by an automated test):
- [x] HTTPS required by the API (`require_https`); web `.htaccess` redirects and sets HSTS
- [x] `password_hash`/`password_verify`; 10-72 character passwords
- [x] PDO prepared statements with emulation off
- [x] Input validation and range checks (T); request size limit (T)
- [x] Output escaping: React escapes by default; map labels are constants
- [x] CSRF token for session writes and login (T)
- [x] HttpOnly, SameSite=Lax, Secure cookies; session ID regenerated at login
- [x] Mobile tokens random, hashed, expiring, rotating, reuse detection (T)
- [x] Device keys hashed, shown once, revocable (T)
- [x] Role and per-device access control (T)
- [x] Rate limiting for login (T), reset, ingestion
- [x] CORS closed unless listed in config
- [x] Audit log of sign-ins and admin actions
- [x] Duplicate/replay rejection by (device, boot, sequence) (T)
- [x] TLS certificate verification on the receiver
- [x] Application code and config outside public_html

Before going live:
- [ ] `config.php` permissions 600, `debug` false
- [ ] Remove local test accounts; create a real administrator; enable 2FA
- [ ] Confirm `https://domain/api/bin/…` and `/tcc_app/…` are not reachable
- [ ] Set retention periods you are comfortable with (GPS is location data)

Known limits:
- LoRa packets are **not encrypted or authenticated**. Anyone on the same radio settings can read
  positions or inject packets; the CRC only detects corruption. Adding AES-GCM would need a protocol
  version 2 with a shared key.
- A replayed device upload older than the packet-log retention (7 days) would not be recognised as
  a duplicate; record times older than 7 days are clamped to the upload time.
- Receiver Wi-Fi password and API key are stored in flash unencrypted.
- The local access-point page has no login beyond the Wi-Fi password.
- The mobile offline cache (includes last positions) is in app-private storage, not encrypted; it is
  cleared at sign-out.
