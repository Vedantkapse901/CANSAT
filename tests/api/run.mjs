#!/usr/bin/env node
// Creates a throwaway database, starts PHP's built-in server and runs api.test.mjs.
// Env: TCC_TEST_DB_HOST/PORT/USER/PASS, MYSQL_BIN (path of the mysql client), PHP_BIN.
// `node run.mjs --serve` keeps the server running for manual testing instead.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const env = process.env;
const flag = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const db = { host: env.TCC_TEST_DB_HOST ?? '127.0.0.1', port: flag('db-port') ?? env.TCC_TEST_DB_PORT ?? '3306', user: env.TCC_TEST_DB_USER ?? 'root', password: env.TCC_TEST_DB_PASS ?? '' };
const name = 'tcc_test';
const serve = process.argv.includes('--serve');
const port = env.TCC_TEST_PORT ?? '8088';
const php = env.PHP_BIN ?? 'php';

const mysql = (sql, database) => execFileSync(flag('mysql') ?? env.MYSQL_BIN ?? 'mysql',
  [`-h${db.host}`, `-P${db.port}`, `-u${db.user}`, ...(db.password ? [`-p${db.password}`] : []), '--default-character-set=utf8mb4', ...(database ? [database] : [])],
  { input: sql, stdio: ['pipe', 'pipe', 'inherit'] }).toString();

mysql(`DROP DATABASE IF EXISTS ${name}; CREATE DATABASE ${name} CHARACTER SET utf8mb4;`);
mysql(readFileSync(path.join(root, 'database/schema.sql'), 'utf8'), name);

const dir = mkdtempSync(path.join(tmpdir(), 'tcc-'));
const q = (s) => `'${String(s).replace(/\\/g, '/').replace(/'/g, "\\'")}'`;
const config = path.join(dir, 'config.php');
writeFileSync(config, `<?php return ['db'=>['host'=>${q(db.host)},'port'=>${Number(db.port)},'name'=>'${name}','user'=>${q(db.user)},'password'=>${q(db.password)}],
'require_https'=>false,'session_dir'=>${q(path.join(dir, 'sessions'))},'device_rate_per_minute'=>1000,'debug'=>true,
'cors_origins'=>['http://localhost:5173'],'app_url'=>'http://localhost:5173'];`);

const childEnv = { ...env, TCC_CONFIG: config, TCC_ADMIN_PASSWORD: env.TCC_TEST_ADMIN_PASSWORD ?? 'local-test-password' };
execFileSync(php, [path.join(root, 'backend/bin/create-admin.php'), 'admin@example.test', 'Test Admin'], { env: childEnv, stdio: 'inherit' });
const server = spawn(php, ['-S', `127.0.0.1:${port}`, path.join(root, 'backend/public/index.php')], { env: childEnv, stdio: ['ignore', 'ignore', serve ? 'inherit' : 'ignore'] });
const base = `http://127.0.0.1:${port}/api/v1`;

for (let i = 0; i < 50; i++) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 100));
}

if (serve) {
  console.log(`API on ${base}  (admin@example.test, password from TCC_TEST_ADMIN_PASSWORD or the default in run.mjs)`);
} else {
  const test = spawn(process.execPath, ['--test', '--test-concurrency=1', path.join(root, 'tests/api/api.test.mjs')], {
    env: { ...childEnv, TCC_BASE: base, TCC_PHP: php, TCC_ROOT: root }, stdio: 'inherit',
  });
  test.on('exit', (code) => { server.kill(); process.exit(code ?? 1); });
}
