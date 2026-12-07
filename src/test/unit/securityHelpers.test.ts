import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  isSafeApiBaseUrl,
  isSafeEntityId,
  isValidUsername,
  sanitizeBrandingLogoDataUrl,
  verifyFileSignatureMatchesMime,
} from '../../shared/security.ts';
import { getApiBaseUrl, resolveApiUrl } from '../../services/apiClient.ts';
import { canAccessModule } from '../../shared/permissions.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';

describe('Security Validation & RBAC Helper Guards', () => {
  beforeEach(() => {
    localStorage.removeItem('printshop_api_base_url');
  });

  afterEach(() => {
    localStorage.removeItem('printshop_api_base_url');
  });

  it('allows only raster base64 data URLs for branding logos and blocks SVG/script payloads', () => {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    expect(sanitizeBrandingLogoDataUrl(validPng)).toEqual({
      valid: true,
      value: validPng,
    });
    expect(sanitizeBrandingLogoDataUrl('')).toEqual({ valid: true, value: '' });

    const svgXss =
      'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
    expect(sanitizeBrandingLogoDataUrl(svgXss).valid).toBe(false);
    expect(sanitizeBrandingLogoDataUrl('javascript:alert(1)').valid).toBe(false);
    expect(sanitizeBrandingLogoDataUrl('https://evil.example/tracker.png').valid).toBe(false);
  });

  it('rejects untrusted localStorage printshop_api_base_url overrides', () => {
    expect(isSafeApiBaseUrl('https://pos.printshop.local')).toBe(true);
    expect(isSafeApiBaseUrl('http://localhost:3000')).toBe(true);
    expect(isSafeApiBaseUrl('http://127.0.0.1:8080')).toBe(true);
    expect(isSafeApiBaseUrl('http://evil.example')).toBe(false);
    expect(isSafeApiBaseUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeApiBaseUrl('https://user:pass@evil.example')).toBe(false);

    localStorage.setItem('printshop_api_base_url', 'http://attacker.example');
    expect(getApiBaseUrl()).toBe('');
    expect(resolveApiUrl('/api/auth/login')).toBe('/api/auth/login');
  });

  it('verifies uploaded file magic bytes against declared MIME types', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n');
    const htmlPayload = new TextEncoder().encode('<script>alert(1)</script>');
    const textBytes = new TextEncoder().encode('Supplier terms Net 30');
    const nulText = new Uint8Array([0x41, 0x00, 0x42]);

    expect(verifyFileSignatureMatchesMime('image/png', pngBytes)).toBe(true);
    expect(verifyFileSignatureMatchesMime('image/png', htmlPayload)).toBe(false);
    expect(verifyFileSignatureMatchesMime('application/pdf', pdfBytes)).toBe(true);
    expect(verifyFileSignatureMatchesMime('application/pdf', htmlPayload)).toBe(false);
    expect(verifyFileSignatureMatchesMime('text/plain', textBytes)).toBe(true);
    expect(verifyFileSignatureMatchesMime('text/plain', nulText)).toBe(false);
  });

  it('validates safe IDs/usernames and gates api-docs UI visibility to settings/user managers', () => {
    expect(isSafeEntityId('srv-custom-123_abc')).toBe(true);
    expect(isSafeEntityId('../etc/passwd')).toBe(false);
    expect(isValidUsername('cashier.one_1')).toBe(true);
    expect(isValidUsername('bad user!')).toBe(false);

    const cashier = { role: 'cashier' as const, customPermissions: {} };
    const manager = { role: 'manager' as const, customPermissions: {} };
    expect(canAccessModule(cashier, DEFAULT_SETTINGS, 'api-docs')).toBe(false);
    expect(canAccessModule(manager, DEFAULT_SETTINGS, 'api-docs')).toBe(true);
  });
});
