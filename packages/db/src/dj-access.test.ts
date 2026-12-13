import { computeSchedule, generateSlug, type InvitableRole } from '@vgb/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from './client';
import { createTestDb, insertTestUser } from './testing';
import { weddingScope } from './wedding-scope';
import {
  acceptInvite,
  createInvite,
  createWedding,
  ensureTenantForUser,
  findInviteByTokenHash,
  getMembershipRole,
  listWeddingsForUser,
  revokeInvite,
} from './weddings';

let db: Database;
let close: () => Promise<void>;
let seq = 0;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
});

afterAll(async () => {
  await close();
});

async function makeWedding(name: string) {
  const owner = await insertTestUser(db);
  const tenantId = await ensureTenantForUser(db, owner.id, name);
  const eventDate = new Date('2026-07-01T15:00:00Z');
  const wedding = await createWedding(db, {
    tenantId,
    createdByUserId: owner.id,
    slug: generateSlug(),
    name,
    eventDate,
    uploadDays: 3,
    plan: 'standard',
    pinCiphertext: 'x',
    ...computeSchedule(eventDate, 3, 'standard'),
  });
  return { owner, wedding };
}

async function invite(
  weddingId: string,
  invitedBy: string,
  email: string,
  role: InvitableRole,
  expiresAt = new Date(Date.now() + 60_000),
) {
  seq += 1;
  const tokenHash = `hash-${seq}`;
  await createInvite(db, {
    weddingId,
    email,
    tokenHash,
    invitedByUserId: invitedBy,
    expiresAt,
    role,
  });
  return (await findInviteByTokenHash(db, tokenHash))!;
}

describe('invite acceptance', () => {
  it('stores the invited role and lets only one concurrent accept win', async () => {
    const { owner, wedding } = await makeWedding('Race');
    const dj = await insertTestUser(db);
    const inv = await invite(wedding.id, owner.id, dj.email, 'dj');
    expect(inv.role).toBe('dj');

    const results = await Promise.all([acceptInvite(db, inv, dj.id), acceptInvite(db, inv, dj.id)]);
    expect(results.filter((r) => r === 'accepted')).toHaveLength(1);
    expect(results.filter((r) => r === 'unavailable')).toHaveLength(1);
    expect(await getMembershipRole(db, wedding.id, dj.id)).toBe('dj');
  });

  it('rejects revoked and expired invites', async () => {
    const { owner, wedding } = await makeWedding('Dead invites');
    const user = await insertTestUser(db);
    const revoked = await invite(wedding.id, owner.id, user.email, 'dj');
    await revokeInvite(db, wedding.id, revoked.id);
    expect(await acceptInvite(db, revoked, user.id)).toBe('unavailable');

    const expired = await invite(
      wedding.id,
      owner.id,
      user.email,
      'dj',
      new Date(Date.now() - 1000),
    );
    expect(await acceptInvite(db, expired, user.id)).toBe('unavailable');
    expect(await getMembershipRole(db, wedding.id, user.id)).toBeNull();
  });

  it('never changes the role of an existing member and keeps the invite unused', async () => {
    const { owner, wedding } = await makeWedding('Conflict');
    const inv = await invite(wedding.id, owner.id, owner.email, 'dj');
    expect(await acceptInvite(db, inv, owner.id)).toBe('role_conflict');
    expect(await getMembershipRole(db, wedding.id, owner.id)).toBe('owner');
    expect((await findInviteByTokenHash(db, inv.tokenHash))?.acceptedAt).toBeNull();
  });

  it('is idempotent for a member who already holds the invited role', async () => {
    const { owner, wedding } = await makeWedding('Same role');
    const user = await insertTestUser(db);
    const first = await invite(wedding.id, owner.id, user.email, 'co_admin');
    expect(await acceptInvite(db, first, user.id)).toBe('accepted');
    const second = await invite(wedding.id, owner.id, user.email, 'co_admin');
    expect(await acceptInvite(db, second, user.id)).toBe('accepted');
    expect(await getMembershipRole(db, wedding.id, user.id)).toBe('co_admin');
  });
});

describe('DJ membership', () => {
  it('lists the wedding for the DJ with the dj role and not for other weddings', async () => {
    const a = await makeWedding('DJ A');
    const b = await makeWedding('DJ B');
    const dj = await insertTestUser(db);
    await acceptInvite(db, await invite(a.wedding.id, a.owner.id, dj.email, 'dj'), dj.id);

    const rows = await listWeddingsForUser(db, dj.id);
    expect(rows.map((r) => [r.wedding.id, r.role])).toEqual([[a.wedding.id, 'dj']]);
    expect(await getMembershipRole(db, b.wedding.id, dj.id)).toBeNull();
    expect(await weddingScope(db, b.wedding.id).guestSessions.getActiveForUser(dj.id)).toBeNull();
  });

  it('materializes one guest session per account and wedding and revives it', async () => {
    const { wedding } = await makeWedding('Sessions');
    const dj = await insertTestUser(db);
    const scope = weddingScope(db, wedding.id);

    const first = await scope.guestSessions.ensureForMember(dj.id, 'DJ Marek');
    const again = await scope.guestSessions.ensureForMember(dj.id, 'DJ Marek');
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ role: 'dj', userId: dj.id, displayName: 'DJ Marek' });
    expect((await scope.guestSessions.getActiveForUser(dj.id))?.id).toBe(first.id);

    await scope.guestSessions.revokeAll();
    expect(await scope.guestSessions.getActiveForUser(dj.id)).toBeNull();
    const revived = await scope.guestSessions.ensureForMember(dj.id, 'Marek');
    expect(revived.id).toBe(first.id);
    expect(revived).toMatchObject({ revokedAt: null, displayName: 'Marek' });
  });

  it('revokes the session of a removed DJ without touching other sessions', async () => {
    const { wedding } = await makeWedding('Removal');
    const dj = await insertTestUser(db);
    const scope = weddingScope(db, wedding.id);
    const guest = await scope.guestSessions.create({ displayName: 'Gość' });
    const djSession = await scope.guestSessions.ensureForMember(dj.id, 'DJ');

    await scope.guestSessions.revokeForUser(dj.id);
    expect(await scope.guestSessions.getActive(djSession.id)).toBeNull();
    expect((await scope.guestSessions.getActive(guest.id))?.id).toBe(guest.id);
  });
});
