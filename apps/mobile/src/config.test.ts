import { describe, expect, it } from 'vitest';
import { PRODUCTION_ORIGIN, resolveApiUrl } from './config';

describe('installed mobile backend', () => {
  it('uses the live web backend without a local env file', () => {
    expect(resolveApiUrl()).toBe(`${PRODUCTION_ORIGIN}/v1`);
    expect(resolveApiUrl('  ')).toBe(`${PRODUCTION_ORIGIN}/v1`);
  });
  it('normalizes an origin or API address to one v1 prefix', () => {
    for (const suffix of ['', '/', '/v1', '/v1/']) expect(resolveApiUrl(PRODUCTION_ORIGIN + suffix)).toBe(`${PRODUCTION_ORIGIN}/v1`);
  });
  it('rejects unsafe or malformed release addresses', () => {
    for (const url of ['http://10.0.2.2:4000/v1', 'https://localhost/v1', 'https://192.168.1.2/v1', 'http://example.com', 'https://user:pass@example.com', 'https://example.com/v1?token=secret', 'https://example.com/v1#fragment', 'https://example.com/other', 'bad-url']) expect(() => resolveApiUrl(url)).toThrow();
  });
  it('permits an explicitly configured local development server', () => {
    expect(resolveApiUrl('http://10.0.2.2:4000', true)).toBe('http://10.0.2.2:4000/v1');
  });
});
