import { createHmac } from 'node:crypto';
import {
  constantTimeEqual,
  fullActivityWindow,
  guestCanView,
  isValidSlug,
  roleCan,
} from '@vgb/core';
import {
  getMembershipRole,
  getWeddingBySlug,
  weddingScope,
  type GuestSession,
  type Wedding,
} from '@vgb/db';
import { cookies } from 'next/headers';
import type { LiveWindow } from '@/components/guest/live-schedule';
import { env } from './env';
import { getUser } from './session';
import { db } from './server';

const COOKIE_PREFIX = 'vgb_g_';
export const GUEST_SESSION_MAX_AGE = 60 * 60 * 24 * 180;
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

function cookieName(weddingId: string): string {
  return COOKIE_PREFIX + weddingId.replaceAll('-', '');
}

function sign(weddingId: string, sessionId: string): string {
  return createHmac('sha256', env().GUEST_SESSION_SECRET)
    .update(`${weddingId}.${sessionId}`)
    .digest('base64url');
}

export async function setGuestCookie(weddingId: string, sessionId: string): Promise<void> {
  (await cookies()).set(cookieName(weddingId), `${sessionId}.${sign(weddingId, sessionId)}`, {
    httpOnly: true,
    secure: env().NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: GUEST_SESSION_MAX_AGE,
  });
}

async function readGuestSessionId(weddingId: string): Promise<string | null> {
  const value = (await cookies()).get(cookieName(weddingId))?.value;
  if (!value) return null;
  const [sessionId, sig] = value.split('.');
  if (!sessionId || !sig || !/^[0-9a-f-]{36}$/.test(sessionId)) return null;
  return constantTimeEqual(sig, sign(weddingId, sessionId)) ? sessionId : null;
}

export async function findWedding(slug: string): Promise<Wedding | null> {
  if (!isValidSlug(slug)) return null;
  return getWeddingBySlug(db(), slug);
}

/**
 * A DJ assigned to this wedding through their account needs no PIN and no cookie: the guest
 * session is derived from the membership on every request, so removing the member (or the
 * wedding) ends access immediately.
 */
async function getMemberDjSession(wedding: Wedding): Promise<GuestSession | null> {
  const user = await getUser();
  if (!user) return null;
  const role = await getMembershipRole(db(), wedding.id, user.id);
  if (!role || !roleCan(role, 'guest_zone.access')) return null;
  const scope = weddingScope(db(), wedding.id);
  const existing = await scope.guestSessions.getActiveForUser(user.id);
  if (existing && existing.displayName === user.name) {
    if (Date.now() - existing.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await scope.guestSessions.touch(existing.id);
    }
    return existing;
  }
  return scope.guestSessions.ensureForMember(user.id, user.name);
}

export async function getGuestSession(wedding: Wedding): Promise<GuestSession | null> {
  const djSession = await getMemberDjSession(wedding);
  if (djSession) return djSession;
  const id = await readGuestSessionId(wedding.id);
  if (!id) return null;
  const scope = weddingScope(db(), wedding.id);
  const session = await scope.guestSessions.getActive(id);
  if (session && Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await scope.guestSessions.touch(session.id);
  }
  return session;
}

export interface Viewer {
  wedding: Wedding;
  guestSession: GuestSession | null;
  isAdmin: boolean;
}

/**
 * Who may see this wedding's files: a guest with a valid session while the gallery is open to
 * guests, or any wedding member (couple, co-admins) as long as the wedding exists.
 */
export async function resolveViewer(slug: string): Promise<Viewer | null> {
  const wedding = await findWedding(slug);
  if (!wedding || wedding.status === 'deleted') return null;

  if (guestCanView(wedding)) {
    const guestSession = await getGuestSession(wedding);
    if (guestSession) return { wedding, guestSession, isAdmin: false };
  }
  const user = await getUser();
  if (user) {
    const role = await getMembershipRole(db(), wedding.id, user.id);
    // Only roles with dashboard access count as admins. A DJ is a guest-zone viewer (handled
    // above, inside the guest window) and must never see hidden media or a closed gallery.
    if (role && roleCan(role, 'wedding.view')) {
      return { wedding, guestSession: null, isAdmin: true };
    }
  }
  return null;
}

/** When guest views use SSE; outside it they refresh rarely so Neon can sleep. */
export function liveWindowOf(wedding: Wedding): LiveWindow {
  if (wedding.status !== 'active' || wedding.blockedAt || !wedding.readOnlyAt) return null;
  const { from, until } = fullActivityWindow({
    eventDate: wedding.eventDate,
    readOnlyAt: wedding.readOnlyAt,
  });
  return { from: from.toISOString(), until: until.toISOString() };
}

/** For guest-only endpoints (upload, delete own, live feed). */
export async function resolveGuest(
  slug: string,
): Promise<{ wedding: Wedding; session: GuestSession } | null> {
  const wedding = await findWedding(slug);
  if (!wedding || !guestCanView(wedding)) return null;
  const session = await getGuestSession(wedding);
  return session ? { wedding, session } : null;
}
