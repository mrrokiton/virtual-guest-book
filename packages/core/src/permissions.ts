export const WEDDING_ROLES = ['owner', 'co_admin', 'dj'] as const;
export type WeddingRole = (typeof WEDDING_ROLES)[number];

export const ROLE_LABELS: Record<WeddingRole, string> = {
  owner: 'Właściciel',
  co_admin: 'Współadministrator',
  dj: 'DJ',
};

/** Roles that can be handed out through an invite (an owner never is). */
export const INVITABLE_ROLES = ['co_admin', 'dj'] as const satisfies readonly WeddingRole[];
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export function isInvitableRole(value: unknown): value is InvitableRole {
  return (INVITABLE_ROLES as readonly unknown[]).includes(value);
}

export type AdminAction =
  | 'wedding.view'
  | 'wedding.edit'
  | 'wedding.activate'
  | 'wedding.rotate_pin'
  | 'wedding.invite'
  | 'wedding.delete'
  | 'wedding.restore'
  | 'media.moderate'
  | 'bingo.manage'
  | 'bingo.verify'
  | 'export.download'
  | 'dj.manage'
  | 'guest_zone.access';

const ROLE_ACTIONS: Record<WeddingRole, ReadonlySet<AdminAction>> = {
  owner: new Set<AdminAction>([
    'wedding.view',
    'wedding.edit',
    'wedding.activate',
    'wedding.rotate_pin',
    'wedding.invite',
    'wedding.delete',
    'wedding.restore',
    'media.moderate',
    'bingo.manage',
    'bingo.verify',
    'export.download',
    'dj.manage',
  ]),
  co_admin: new Set<AdminAction>([
    'wedding.view',
    'wedding.edit',
    'media.moderate',
    'bingo.manage',
    'bingo.verify',
    'export.download',
    'dj.manage',
  ]),
  // A DJ works in the guest zone only: no dashboard, no moderation, no export.
  dj: new Set<AdminAction>(['guest_zone.access']),
};

export function roleCan(role: WeddingRole, action: AdminAction): boolean {
  return ROLE_ACTIONS[role].has(action);
}

/** Whether `actor` may invite or remove a member holding `target`. Owners are never managed. */
export function canManageRole(actor: WeddingRole, target: WeddingRole): boolean {
  if (target === 'co_admin') return roleCan(actor, 'wedding.invite');
  if (target === 'dj') return roleCan(actor, 'dj.manage');
  return false;
}

/**
 * Platform admins manage accounts and can block a wedding, but deliberately get no access to
 * wedding galleries: guests' photos stay visible only to the couple and their helpers.
 */
export type PlatformAction = 'platform.list' | 'platform.block_wedding';

export function canGuestDeleteMedia(
  media: { guestSessionId: string | null },
  guestSessionId: string,
): boolean {
  return media.guestSessionId !== null && media.guestSessionId === guestSessionId;
}
