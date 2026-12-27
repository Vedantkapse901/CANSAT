#!/usr/bin/env bash
# Builds deployment/build/: the files to upload to cPanel. Run from anywhere (Git Bash, Linux, macOS).
set -euo pipefail
cd "$(dirname "$0")/.."
out=deployment/build
rm -rf "$out"
mkdir -p "$out/public_html/api" "$out/tcc_app/config" "$out/tcc_app/storage/sessions" "$out/database"

(cd web && npm ci && npm run build)
cp -r web/dist/. "$out/public_html/"
cp backend/public/index.php backend/public/.htaccess "$out/public_html/api/"
# Application code lives outside public_html.
cp -r backend/src backend/bin "$out/tcc_app/"
cp backend/config/config.example.php backend/config/.htaccess "$out/tcc_app/config/"
printf 'Require all denied\n' > "$out/tcc_app/.htaccess"
# Tells the front controller where the application is: ../../tcc_app relative to public_html/api.
cat > "$out/public_html/api/app-path.php" <<'PHP'
<?php
// Adjust if tcc_app is not next to public_html (for example when using a subdomain folder).
return dirname(__DIR__, 2) . '/tcc_app';
PHP
cp database/schema.sql "$out/database/"
cp -r database/migrations "$out/database/"
echo "Package ready in $out"
