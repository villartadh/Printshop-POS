import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getApiBaseUrl, resolveApiUrl } from '../../services/apiClient.ts';

describe('API Base URL resolution for web, Electron, and Capacitor', () => {
  beforeEach(() => {
    localStorage.removeItem('printshop_api_base_url');
  });

  afterEach(() => {
    localStorage.removeItem('printshop_api_base_url');
  });

  it('defaults to relative API paths when no override is configured', () => {
    expect(getApiBaseUrl()).toBe('');
    expect(resolveApiUrl('/api/health')).toBe('/api/health');
    expect(resolveApiUrl('api/services')).toBe('api/services');
  });

  it('prepends stored printshop_api_base_url and strips trailing slashes', () => {
    localStorage.setItem('printshop_api_base_url', 'https://pos.printshop.local///');
    expect(getApiBaseUrl()).toBe('https://pos.printshop.local');
    expect(resolveApiUrl('/api/health')).toBe('https://pos.printshop.local/api/health');
    expect(resolveApiUrl('api/orders')).toBe('https://pos.printshop.local/api/orders');
  });

  it('passes through already-absolute URLs unchanged', () => {
    localStorage.setItem('printshop_api_base_url', 'https://pos.printshop.local');
    expect(resolveApiUrl('https://other.example.com/api/health')).toBe(
      'https://other.example.com/api/health',
    );
  });
});
