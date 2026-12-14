import { describe, expect, it } from 'vitest';
import { buildTableMenuUrl, extractTableQrToken } from '../lib/qr';

const token = '8a32b79f0d1246ec91f34a72c8d605f19b07a4e63c21d8f5';

describe('table QR links', () => {
  it('creates a menu link on the deployed site origin', () => {
    const url = new URL(buildTableMenuUrl(token));
    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toMatch(/\/m\/[a-f0-9]{48}$/);
    expect(url.pathname.endsWith(token)).toBe(true);
  });

  it('extracts only table tokens from app menu links or raw-token QR codes', () => {
    expect(extractTableQrToken(`https://restaurant.example/online-menu-card/m/${token}`)).toBe(token);
    expect(extractTableQrToken(token)).toBe(token);
    expect(extractTableQrToken('https://restaurant.example/menu/23')).toBeNull();
    expect(extractTableQrToken('javascript:alert(1)')).toBeNull();
  });
});
