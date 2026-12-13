import { describe, expect, it } from 'vitest';
import { safeNextPath, withNext } from './next-path';

describe('safeNextPath', () => {
  it('keeps same-site absolute paths', () => {
    expect(safeNextPath('/invite/abc')).toBe('/invite/abc');
    expect(safeNextPath('/dashboard/weddings/1?x=1')).toBe('/dashboard/weddings/1?x=1');
  });

  it('falls back for anything that could leave the site', () => {
    for (const bad of [
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      'javascript:alert(1)',
      'invite/abc',
      '/a\nb',
      '',
      null,
      undefined,
    ]) {
      expect(safeNextPath(bad)).toBe('/dashboard');
    }
  });
});

describe('withNext', () => {
  it('adds an encoded next only when it differs from the default', () => {
    expect(withNext('/login', '/dashboard')).toBe('/login');
    expect(withNext('/login', '/invite/abc')).toBe('/login?next=%2Finvite%2Fabc');
  });
});
