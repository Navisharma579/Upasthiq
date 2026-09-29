import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@upasthiq/contracts';
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(async () => 'stored-token'), setItemAsync: vi.fn(async () => {}), deleteItemAsync: vi.fn(async () => {}), WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1 }));
import { api, API_URL, clearToken, persistSession, restoreToken } from './api';

afterEach(async () => { await clearToken(); vi.unstubAllGlobals(); });
describe('native API transport', () => {
  it('accepts a successful empty delete response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    await expect(api('/announcements/test', { method: 'DELETE' })).resolves.toBeUndefined();
  });
  it('restores the secure session and uses bearer auth on the shared backend', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })); vi.stubGlobal('fetch', fetcher);
    expect(await restoreToken()).toBe(true);
    await api('/me/profile');
    expect(fetcher).toHaveBeenCalledWith(`${API_URL}/me/profile`, expect.objectContaining({ credentials: 'omit', headers: expect.objectContaining({ Authorization: 'Bearer stored-token' }) }));
  });
  it('sends login JSON and does not attach tokens after logout', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 })); vi.stubGlobal('fetch', fetcher);
    await persistSession({ token: 'new-token' } as Session); await clearToken();
    await api('/auth/login', { method: 'POST', body: { client: 'mobile', email: 'test@example.test', password: 'test-only' } });
    expect(fetcher.mock.calls[0]).toEqual([`${API_URL}/auth/login`, expect.objectContaining({ method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ client: 'mobile', email: 'test@example.test', password: 'test-only' }) })]);
  });
  it('distinguishes invalid credentials and non-JSON server errors from offline failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials.' }), { status: 401 })));
    await expect(api('/auth/login')).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>failure</html>', { status: 502 })));
    await expect(api('/me/profile')).rejects.toMatchObject({ status: 502, code: 'REQUEST_FAILED' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Network failed'); }));
    await expect(api('/me/profile')).rejects.toMatchObject({ status: 0, code: 'OFFLINE' });
  });
});
