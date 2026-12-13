// Shared helpers for the local development scripts. Plain Node, no dependencies.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const ENV_FILE = fileURLToPath(new URL('../../.env', import.meta.url));

export const TEST_DATABASE = 'vgb_test';
export const TEST_BUCKET = 'vgb-media-test';
export const E2E_PORT = 3100;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Keys that connect to real third-party accounts. None of them belongs in a local `.env`. */
const REMOTE_ONLY_KEYS = [
  'RESEND_API_KEY',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_STREAM_API_TOKEN',
  'CLOUDFLARE_STREAM_WEBHOOK_SECRET',
  'FLY_API_TOKEN',
  'SENTRY_DSN',
];

export function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

export function info(message) {
  console.info(`› ${message}`);
}

export function readEnvFile() {
  if (!existsSync(ENV_FILE)) {
    fail('Brak pliku .env w katalogu głównym. Uruchom najpierw: pnpm env:init');
  }
  return parseEnv(readFileSync(ENV_FILE, 'utf8'));
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * Refuses to continue unless every service in `.env` is on this machine and no production
 * credential is configured. Every script that writes or deletes data calls this first.
 */
export function assertLocalEnv(env = readEnvFile()) {
  const problems = [];
  if (env.NODE_ENV === 'production') problems.push('NODE_ENV=production w .env');
  for (const key of ['DATABASE_URL', 'S3_ENDPOINT', 'APP_URL']) {
    const host = hostOf(env[key] ?? '');
    if (!host || !LOCAL_HOSTS.has(host)) problems.push(`${key} nie wskazuje na localhost`);
  }
  if (env.S3_PUBLIC_ENDPOINT && !LOCAL_HOSTS.has(hostOf(env.S3_PUBLIC_ENDPOINT) ?? '')) {
    problems.push('S3_PUBLIC_ENDPOINT nie wskazuje na localhost');
  }
  if (env.SMTP_URL && !LOCAL_HOSTS.has(hostOf(env.SMTP_URL) ?? '')) {
    problems.push('SMTP_URL nie wskazuje na localhost');
  }
  for (const key of REMOTE_ONLY_KEYS) {
    if (env[key]) problems.push(`${key} jest ustawiony (klucz do prawdziwego konta)`);
  }
  if (problems.length) {
    fail(
      `To polecenie działa tylko na lokalnym środowisku. Popraw .env:\n  - ${problems.join('\n  - ')}`,
    );
  }
  return env;
}

/** The same database URL pointed at another database name on the same server. */
export function withDatabase(url, name) {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

const DOCKER_DESKTOP_CLI = 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe';

let dockerBin;
/** `docker` from PATH, or the Docker Desktop CLI when a terminal predates the install. */
export function docker() {
  if (dockerBin) return dockerBin;
  if (spawnSync('docker', ['--version'], { stdio: 'ignore' }).status === 0) {
    return (dockerBin = 'docker');
  }
  if (process.platform === 'win32' && existsSync(DOCKER_DESKTOP_CLI)) {
    return (dockerBin = DOCKER_DESKTOP_CLI);
  }
  fail(
    'Nie znaleziono Dockera. Zainstaluj Docker Desktop (instrukcja: docs/local-dev.md, sekcja „Pierwsze uruchomienie”).',
  );
}

export function assertDockerRunning() {
  const result = spawnSync(docker(), ['info'], { stdio: 'ignore' });
  if (result.status !== 0) {
    fail(
      'Docker jest zainstalowany, ale nie działa. Uruchom Docker Desktop i poczekaj, aż ikona w zasobniku przestanie się kręcić. ' +
        'Jeśli Docker zgłasza błąd WSL lub wirtualizacji, zobacz docs/local-dev.md, sekcja „Rozwiązywanie problemów”.',
    );
  }
}

/** Runs a command with inherited output and resolves with its exit code. */
export function run(command, args, { env, cwd = ROOT, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      stdio: 'inherit',
      // pnpm is a .cmd shim on Windows; docker.exe must not go through a shell (quoting).
      shell: process.platform === 'win32' && command === 'pnpm',
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0 || allowFailure) resolve(code ?? 1);
      else reject(new Error(`${command} ${args.join(' ')} zakończył się kodem ${code}`));
    });
  });
}

export function compose(args, options) {
  return run(docker(), ['compose', ...args], options);
}

/** Output of a command, for small queries (psql). */
export function capture(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')}: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

export function psql(sql, database = 'vgb') {
  return capture(docker(), [
    'compose',
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'vgb',
    '-d',
    database,
    '-v',
    'ON_ERROR_STOP=1',
    '-tAc',
    sql,
  ]);
}

/** Runs an `aws` CLI script against the local S3 stand-in in a throwaway container. */
export function s3(script) {
  return compose(['run', '--rm', '--entrypoint', '/bin/sh', 'minio-setup', '-c', script]);
}
export async function startInfra() {
  assertDockerRunning();
  info('Uruchamiam Postgres, S3 (RustFS) i Mailpit…');
  await compose(['up', '-d', '--wait', 'postgres', 'minio', 'mailpit']);
  info('Przygotowuję buckety S3…');
  await compose(['run', '--rm', 'minio-setup']);
}

/** Recreates the disposable test database, so e2e never inherits rate limits or data from earlier runs. */
export async function ensureTestDatabase() {
  info(`Odtwarzam bazę testową ${TEST_DATABASE}…`);
  psql(`drop database if exists ${TEST_DATABASE} with (force)`, 'postgres');
  psql(`create database ${TEST_DATABASE}`, 'postgres');
}
export async function waitForUrl(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
