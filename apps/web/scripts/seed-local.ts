/**
 * Usage: pnpm db:seed (via scripts/local/cli.mjs, which first refuses a non-local .env).
 * Creates ready-to-use local accounts and one active wedding through the same code paths as the
 * app: Better Auth sign-up, `@vgb/db` helpers and the real invite flow. Running it again only
 * prints the summary.
 */
import {
  activate,
  BINGO_MODULE_KEY,
  computeSchedule,
  encryptSecret,
  generateSlug,
  MUSIC_MODULE_KEY,
  normalizeMusicBody,
  toWarsawDateInput,
  warsawMidnight,
  type InvitableRole,
} from '@vgb/core';
import {
  acceptInvite,
  applyWeddingTransition,
  createInvite,
  createWedding,
  ensureTenantForUser,
  findInviteByTokenHash,
  findUserByEmail,
  grantPlatformAdmin,
  listWeddingsForUser,
  markEmailVerified,
  toLifecycle,
  updateWedding,
  weddingScope,
  type User,
} from '@vgb/db';
import { randomUUID } from 'node:crypto';
import { auth } from '../src/lib/auth';
import { env } from '../src/lib/env';
import { db } from '../src/lib/server';

const PASSWORD = 'lokalne-haslo-123';
const PIN = 'WESELE';
const WEDDING_NAME = 'Wesele lokalne';

const ACCOUNTS = {
  couple: { email: 'para@vgb.local', name: 'Ania i Tomek' },
  coAdmin: { email: 'wspoladmin@vgb.local', name: 'Świadek Kasia' },
  dj: { email: 'dj@vgb.local', name: 'DJ Marek' },
  admin: { email: 'admin@vgb.local', name: 'Administrator' },
} as const;

const host = new URL(env().DATABASE_URL).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(host) || env().NODE_ENV === 'production') {
  console.error('Dane startowe można wgrać tylko do lokalnej bazy.');
  process.exit(1);
}

async function ensureUser({ email, name }: { email: string; name: string }): Promise<User> {
  const existing = await findUserByEmail(db(), email);
  if (existing) return existing;
  await auth().api.signUpEmail({ body: { email, password: PASSWORD, name } });
  const created = await findUserByEmail(db(), email);
  if (!created) throw new Error(`Sign-up did not create ${email}`);
  await markEmailVerified(db(), created.id);
  return created;
}

async function addMember(weddingId: string, owner: User, member: User, role: InvitableRole) {
  const tokenHash = `seed-${randomUUID()}`;
  await createInvite(db(), {
    weddingId,
    email: member.email,
    tokenHash,
    invitedByUserId: owner.id,
    expiresAt: new Date(Date.now() + 60_000),
    role,
  });
  await acceptInvite(db(), (await findInviteByTokenHash(db(), tokenHash))!, member.id);
}

async function createLocalWedding(couple: User) {
  const tenantId = await ensureTenantForUser(db(), couple.id, couple.name);
  const eventDate = warsawMidnight(toWarsawDateInput(new Date()))!;
  const draft = await createWedding(db(), {
    tenantId,
    createdByUserId: couple.id,
    slug: generateSlug(),
    name: WEDDING_NAME,
    eventDate,
    uploadDays: 3,
    plan: 'standard',
    pinCiphertext: encryptSecret(PIN, env().PIN_ENCRYPTION_KEY),
    ...computeSchedule(eventDate, 3, 'standard'),
  });
  const approved = (await updateWedding(db(), draft.id, { approvedAt: new Date() }))!;
  await applyWeddingTransition(
    db(),
    draft.id,
    'draft',
    activate(toLifecycle(approved), new Date()),
  );

  const scope = weddingScope(db(), draft.id);
  await scope.modules.set(MUSIC_MODULE_KEY, true, { fairQueue: false });
  await scope.modules.set(BINGO_MODULE_KEY, true);
  for (const task of ['Zdjęcie z parą młodą', 'Pierwszy taniec', 'Toast weselny']) {
    await scope.bingo.tasks.create(task);
  }
  const guest = await scope.guestSessions.create({ displayName: 'Ciocia Zosia' });
  for (const body of ['Dancing Queen', 'Przez twe oczy zielone']) {
    await scope.music.create({
      guestSessionId: guest.id,
      authorName: 'Ciocia Zosia',
      kind: 'track',
      body,
      bodyKey: normalizeMusicBody(body),
      fairQueue: false,
    });
  }
  await scope.audit({ actorType: 'system', action: 'wedding.seeded_locally' });
  return draft;
}

const couple = await ensureUser(ACCOUNTS.couple);
const coAdmin = await ensureUser(ACCOUNTS.coAdmin);
const dj = await ensureUser(ACCOUNTS.dj);
const admin = await ensureUser(ACCOUNTS.admin);
await grantPlatformAdmin(db(), admin.id);

let wedding = (await listWeddingsForUser(db(), couple.id)).find(
  (row) => row.wedding.name === WEDDING_NAME,
)?.wedding;
if (!wedding) {
  wedding = await createLocalWedding(couple);
  await addMember(wedding.id, couple, coAdmin, 'co_admin');
  await addMember(wedding.id, couple, dj, 'dj');
  console.info('Utworzono dane startowe.');
} else {
  console.info('Dane startowe już istnieją.');
}

const app = env().APP_URL;
console.info(`
Konta (hasło dla wszystkich: ${PASSWORD}):
  para        ${ACCOUNTS.couple.email}
  współadmin  ${ACCOUNTS.coAdmin.email}
  DJ          ${ACCOUNTS.dj.email}
  superadmin  ${ACCOUNTS.admin.email}   (${app}/admin)

Wesele „${WEDDING_NAME}”
  panel       ${app}/dashboard/weddings/${wedding.id}
  goście      ${app}/w/${wedding.slug}   PIN: ${PIN}
  e-maile     http://localhost:8025
`);
process.exit(0);
