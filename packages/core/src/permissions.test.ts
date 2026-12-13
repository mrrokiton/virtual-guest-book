import { describe, expect, it } from 'vitest';
import { canGuestDeleteMedia, canManageRole, roleCan, type AdminAction } from './permissions';

describe('roleCan', () => {
  it('lets co-admins moderate but not delete the wedding or invite others', () => {
    expect(roleCan('co_admin', 'media.moderate')).toBe(true);
    expect(roleCan('co_admin', 'wedding.delete')).toBe(false);
    expect(roleCan('co_admin', 'wedding.invite')).toBe(false);
    expect(roleCan('co_admin', 'wedding.rotate_pin')).toBe(false);
    expect(roleCan('co_admin', 'bingo.manage')).toBe(true);
    expect(roleCan('co_admin', 'bingo.verify')).toBe(true);
  });

  it('gives owners every action', () => {
    expect(roleCan('owner', 'wedding.delete')).toBe(true);
    expect(roleCan('owner', 'wedding.invite')).toBe(true);
  });

  it('keeps the DJ out of every dashboard action', () => {
    const actions: AdminAction[] = [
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
    ];
    for (const action of actions) expect(roleCan('dj', action)).toBe(false);
    expect(roleCan('dj', 'guest_zone.access')).toBe(true);
    expect(roleCan('owner', 'guest_zone.access')).toBe(false);
  });

  it('lets owners and co-admins manage DJs', () => {
    expect(roleCan('owner', 'dj.manage')).toBe(true);
    expect(roleCan('co_admin', 'dj.manage')).toBe(true);
  });
});

describe('canManageRole', () => {
  it('lets only the owner manage co-admins', () => {
    expect(canManageRole('owner', 'co_admin')).toBe(true);
    expect(canManageRole('co_admin', 'co_admin')).toBe(false);
    expect(canManageRole('dj', 'co_admin')).toBe(false);
  });

  it('lets owners and co-admins manage DJs, never the reverse', () => {
    expect(canManageRole('owner', 'dj')).toBe(true);
    expect(canManageRole('co_admin', 'dj')).toBe(true);
    expect(canManageRole('dj', 'dj')).toBe(false);
  });

  it('never manages owners', () => {
    expect(canManageRole('owner', 'owner')).toBe(false);
    expect(canManageRole('co_admin', 'owner')).toBe(false);
  });
});

describe('canGuestDeleteMedia', () => {
  it('only allows the uploading session', () => {
    expect(canGuestDeleteMedia({ guestSessionId: 's1' }, 's1')).toBe(true);
    expect(canGuestDeleteMedia({ guestSessionId: 's1' }, 's2')).toBe(false);
    expect(canGuestDeleteMedia({ guestSessionId: null }, 's1')).toBe(false);
  });
});
