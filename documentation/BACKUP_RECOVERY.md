# Backup and Recovery

## Back up
- **Database:** cPanel > Backup > Download a MySQL Database Backup, or daily cron:
  `mysqldump --single-transaction -u USER -p'PASSWORD' DB | gzip > /home/USER/backups/tcc-$(date +\%u).sql.gz`
  (keeps 7 rotating files). Store the folder outside `public_html`, restrict it to your user and copy
  it off the server regularly. Putting the password in `~/.my.cnf` (mode 600) is safer than in the
  cron line.
- **Files:** `tcc_app/config/config.php` (the only file not in the repository).
- Backups contain password hashes and GPS history: treat them as confidential.

## Restore
1. Create an empty database and import the dump in phpMyAdmin.
2. Upload the package again and restore `config.php`.
3. Sign in; check Admin > System and that the cron job runs.
4. If the server may have been compromised: rotate device keys, change passwords, and run
   `UPDATE auth_tokens SET revoked_at = UTC_TIMESTAMP();`.

Test a restore into a spare database at least once.
