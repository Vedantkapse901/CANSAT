# cPanel Deployment Guide

Nothing here has been run on a real cPanel account; only the local equivalent was tested.
Menu names vary a little between hosts.

## 0. Build the package (on your PC)
```
bash deployment/build-package.sh
```
This produces `deployment/build/` with `public_html/`, `tcc_app/` and `database/`.

## 1. Domain or subdomain
cPanel > **Domains** > Create a New Domain, e.g. `telemetry.example.com`. Note its document root.
Below, `DOCROOT` means that folder and `HOME` means `/home/CPANELUSER`.

## 2-4. Database
1. **MySQL Databases** > create a database (becomes `cpaneluser_telemetry`).
2. Create a user with a long generated password.
3. Add the user to the database with: SELECT, INSERT, UPDATE, DELETE. Also grant CREATE, ALTER,
   INDEX and REFERENCES while importing; you may remove those four afterwards.

## 5. Import the schema
**phpMyAdmin** > select the database > Import > `database/schema.sql`. Import into an empty database.

## 6-7. PHP
**MultiPHP Manager** (or *Select PHP Version*): PHP 8.2 or newer. Required extensions: `pdo_mysql`
(sometimes `nd_pdo_mysql`) and `json`. `openssl` only for SMTP email. Nothing else is needed.

## 8-9. Upload
- Upload the **contents** of `build/public_html/` into `DOCROOT` (enable "show hidden files" so
  `.htaccess` is included).
- Upload `build/tcc_app/` to `HOME/tcc_app`, **outside** any web-visible folder.
- Edit `DOCROOT/api/app-path.php` so it returns the real path, e.g. `return '/home/CPANELUSER/tcc_app';`.

## 10-11. Configuration
Copy `HOME/tcc_app/config/config.example.php` to `config.php` and set the database name, user,
password and `app_url`. Leave `require_https` true. Set file permissions to 600.

The website calls `/api/v1` on its own origin, so no API URL needs configuring. To host the API
elsewhere, build with `VITE_API_BASE=https://host/api/v1` and add the site to `cors_origins`.

## 12. SSL
**SSL/TLS Status** > Run AutoSSL for the domain. Confirm `https://` loads without warnings.
`.htaccess` redirects HTTP to HTTPS. If the host loops, its proxy terminates TLS: set
`trust_proxy` true in `config.php`, or remove the redirect and use cPanel's "Force HTTPS Redirect".

## 13. First administrator
With **Terminal** or SSH:
```
php ~/tcc_app/bin/create-admin.php you@example.com "Your Name"
```
The password is typed at the prompt. Use the same PHP version as the site (some hosts need
`/opt/cpanel/ea-php82/root/usr/bin/php`).

Without any shell: add a one-off cron job (step 17) that runs
`TCC_ADMIN_PASSWORD='temporary-password' php /home/CPANELUSER/tcc_app/bin/create-admin.php you@example.com "Your Name"`,
wait for it to run, delete the job, then sign in and **change the password** immediately (the
temporary one was visible in the cron settings).

## 14-15. Register the hardware
Sign in > **Admin > Devices and keys**:
1. Register `RX-0001`, type receiver.
2. Register `TX-0001`, type transmitter, receiver `RX-0001`.
3. On `RX-0001` press **Keys > Generate key** and copy it (shown once).
4. **Admin > Users**: assign the transmitter to non-admin users.

## 16. Receiver firmware
Copy `secrets.example.h` to `secrets.h`; set Wi-Fi, `API_URL`
(`https://telemetry.example.com/api/v1/telemetry/batch`), the key and `RECEIVER_ID`. See
[WIRING.md](../documentation/WIRING.md) and [LOCAL_DEVELOPMENT.md](../documentation/LOCAL_DEVELOPMENT.md).

## 17. Cron job
**Cron Jobs** > every minute:
```
/usr/local/bin/php /home/CPANELUSER/tcc_app/bin/cron.php >/dev/null 2>&1
```
If the host only allows every 5 minutes, that works; offline alerts are just slower.
**Admin > System** shows the last cron run.

## 18. Test ingestion
```
curl https://telemetry.example.com/api/v1/health
curl -X POST https://telemetry.example.com/api/v1/telemetry/batch -H "Content-Type: application/json" -H "X-Device-Key: YOUR_KEY" -d "{\"receiver\":{},\"records\":[]}"
```
Both should return `"ok":true`. To test with data, register demo devices and run
`tests/simulator/demo.mjs` (see the local development guide), then turn demo mode off and purge.

## 19-21. Website and mobile
Sign in to the site, then build the app with your URL:
```
cd mobile
flutter build apk --release --dart-define=API_URL=https://telemetry.example.com/api/v1
```
Copy `build/app/outputs/flutter-apk/app-release.apk` to the phone and allow installation from that
source. The server URL can also be changed on the app's sign-in screen.

## 22. Backups
See [BACKUP_RECOVERY.md](../documentation/BACKUP_RECOVERY.md).

## If the host lacks something
| Missing | Alternative |
|---|---|
| `mod_rewrite` | call `/api/v1/index.php?route=/health` style URLs; build the web app with `VITE_API_BASE` accordingly is not supported, so ask the host to enable it |
| `mod_headers` | security headers are skipped for static files; the API sets its own |
| `Authorization` header stripped | the shipped `.htaccess` forwards it; if it is still lost, ask the host to enable `CGIPassAuth` |
| SMTP port blocked | use the cPanel mail account on port 465 or leave email disabled |
