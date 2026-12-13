// Local development entry point: `node scripts/local/cli.mjs <command>`, wrapped by the
// `pnpm local*`, `pnpm db:*`, `pnpm test:e2e:*` and `pnpm verify:*` scripts in package.json.
// Nothing here talks to production: every command that writes data calls assertLocalEnv first.
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import {
  assertDockerRunning,
  assertLocalEnv,
  compose,
  docker,
  E2E_PORT,
  ensureTestDatabase,
  ENV_FILE,
  fail,
  info,
  s3,
  psql,
  readEnvFile,
  run,
  startInfra,
  TEST_BUCKET,
  TEST_DATABASE,
  waitForUrl,
  withDatabase,
} from './lib.mjs';

const EXAMPLE_FILE = fileURLToPath(new URL('../../.env.example', import.meta.url));
const MAILPIT_URL = 'http://localhost:8025';
const [command, ...rest] = process.argv.slice(2);

const secret = () => randomBytes(32).toString('base64');

function envInit() {
  if (existsSync(ENV_FILE)) {
    const current = parseEnv(readFileSync(ENV_FILE, 'utf8'));
    const example = parseEnv(readFileSync(EXAMPLE_FILE, 'utf8'));
    const missing = Object.keys(example).filter((key) => !(key in current));
    info('Plik .env już istnieje, nie nadpisuję go.');
    if (missing.length) info(`Brakujące klucze względem .env.example: ${missing.join(', ')}`);
    return;
  }
  copyFileSync(EXAMPLE_FILE, ENV_FILE);
  const filled = readFileSync(ENV_FILE, 'utf8')
    .replace(/^BETTER_AUTH_SECRET=.*$/m, `BETTER_AUTH_SECRET=${secret()}`)
    .replace(/^GUEST_SESSION_SECRET=.*$/m, `GUEST_SESSION_SECRET=${secret()}`)
    .replace(/^PIN_ENCRYPTION_KEY=.*$/m, `PIN_ENCRYPTION_KEY=${secret()}`);
  writeFileSync(ENV_FILE, filled);
  info('Utworzono .env z losowymi sekretami. Wszystkie usługi wskazują na ten komputer.');
}

async function migrate(env) {
  info('Migracje bazy…');
  await run('pnpm', ['db:migrate'], { env });
}

async function seed() {
  info('Dane startowe…');
  await run('pnpm', ['--filter', '@vgb/web', 'seed-local']);
}

async function up({ withApps }) {
  assertLocalEnv();
  await startInfra();
  await migrate();
  await seed();
  if (!withApps) {
    info('Usługi działają. Aplikację uruchomisz: pnpm dev');
    return;
  }
  info('Start aplikacji (http://localhost:3000) i workera. Zatrzymanie: Ctrl+C.');
  info('Usługi w Dockerze działają dalej; zatrzymasz je poleceniem: pnpm local:down');
  await run('pnpm', ['dev'], { allowFailure: true });
}

async function reset() {
  const env = assertLocalEnv();
  assertDockerRunning();
  const database = new URL(env.DATABASE_URL).pathname.slice(1) || 'vgb';
  const bucket = env.S3_BUCKET || 'vgb-media';
  await startInfra();
  info(`Usuwam lokalną bazę ${database} i pliki z bucketu ${bucket}…`);
  psql(`drop database if exists "${database}" with (force)`, 'postgres');
  psql(`create database "${database}"`, 'postgres');
  await s3(
    `aws --endpoint-url http://minio:9000 s3 rm s3://${bucket} --recursive >/dev/null 2>&1 || true`,
  );
  await migrate();
  await seed();
  info('Gotowe: czysta baza z danymi startowymi.');
}

async function playwright(env, args) {
  await run('pnpm', ['--filter', '@vgb/web', 'exec', 'playwright', 'install', 'chromium'], {
    env,
  });
  const code = await run('pnpm', ['--filter', '@vgb/web', 'exec', 'playwright', 'test', ...args], {
    env,
    allowFailure: true,
  });
  if (code !== 0) {
    info('Raport z błędami: pnpm --filter @vgb/web exec playwright show-report');
    process.exit(code);
  }
}

/** Fast check against the running dev server and its worker (data lands in the dev database). */
async function e2eDev(args) {
  const env = assertLocalEnv();
  if (!(await waitForUrl(`${env.APP_URL}/api/health`, 3_000))) {
    fail('Aplikacja nie działa. Uruchom ją w osobnym terminalu: pnpm local');
  }
  await playwright({ ...env, MAILPIT_URL, E2E_SKIP_WORKER: '1' }, args);
}

/** Production build on its own port, database and bucket, like CI. */
async function e2eLocal(args) {
  const fileEnv = assertLocalEnv();
  await startInfra();
  await ensureTestDatabase();
  const env = {
    ...fileEnv,
    NODE_ENV: 'production',
    APP_URL: `http://localhost:${E2E_PORT}`,
    DATABASE_URL: withDatabase(fileEnv.DATABASE_URL, TEST_DATABASE),
    S3_BUCKET: TEST_BUCKET,
    MAILPIT_URL,
  };
  await migrate(env);
  info('Build produkcyjny aplikacji…');
  await run('pnpm', ['--filter', '@vgb/web', 'build'], { env });
  await playwright(env, args);
}

async function images() {
  assertDockerRunning();
  for (const app of ['worker', 'web']) {
    info(`Próbny build obrazu ${app} (bez publikacji i bez wdrożenia)…`);
    await run(docker(), ['build', '-f', `apps/${app}/Dockerfile`, '-t', `vgb-${app}:local`, '.']);
  }
}

const commands = {
  'env-init': envInit,
  up: () => up({ withApps: true }),
  infra: () => up({ withApps: false }),
  down: () => {
    readEnvFile();
    return compose(['stop']);
  },
  logs: () => compose(['logs', '-f', '--tail', '100', ...rest]),
  reset,
  seed: () => {
    assertLocalEnv();
    return seed();
  },
  'e2e-dev': () => e2eDev(rest),
  'e2e-local': () => e2eLocal(rest),
  images,
};

const handler = commands[command];
if (!handler)
  fail(`Nieznane polecenie: ${command ?? '(brak)'}. Dostępne: ${Object.keys(commands).join(', ')}`);
try {
  await handler();
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}
