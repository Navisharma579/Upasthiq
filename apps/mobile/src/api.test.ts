import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@upasthiq/contracts';
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(async () => 'stored-token'), setItemAsync: vi.fn(async () => {}), deleteItemAsync: vi.fn(async () => {}), WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1 }));
import { api, API_URL, clearCache, clearToken, getCached, invalidateCache, persistSession, restoreToken, setCached } from './api';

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
  it('serves cached responses instantly on subsequent GET requests without network roundtrips', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ title: 'Cached leaves' }), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);

    const first = await api<{ title: string }>('/leaves/types');
    expect(first.title).toBe('Cached leaves');
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Second call should return immediately from in-memory cache without hitting network
    const second = await api<{ title: string }>('/leaves/types');
    expect(second.title).toBe('Cached leaves');
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Direct synchronous cache access should also return the cached data
    expect(getCached<{ title: string }>('/leaves/types')?.title).toBe('Cached leaves');
  });
  it('deduplicates concurrent in-flight GET requests to the same endpoint', async () => {
    let resolveCall: (res: Response) => void;
    const pendingPromise = new Promise<Response>(resolve => { resolveCall = resolve; });
    const fetcher = vi.fn(async () => pendingPromise);
    vi.stubGlobal('fetch', fetcher);

    const call1 = api<{ data: number }>('/attendance/summary');
    const call2 = api<{ data: number }>('/attendance/summary');

    expect(fetcher).toHaveBeenCalledTimes(1);

    resolveCall!(new Response(JSON.stringify({ data: 42 }), { status: 200 }));
    const [res1, res2] = await Promise.all([call1, call2]);
    expect(res1.data).toBe(42);
    expect(res2.data).toBe(42);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('automatically invalidates cached entries when a mutation occurs', async () => {
    setCached('/attendance/history', { items: [] });
    setCached('/me/workspace', { live: null });
    expect(getCached('/attendance/history')).toBeDefined();
    expect(getCached('/me/workspace')).toBeDefined();

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ punch: { id: 'p1' } }), { status: 200 })));
    await api('/attendance/punch-in', { method: 'POST', body: { workMode: 'office' } });

    // Cache should be automatically invalidated for attendance and workspace
    expect(getCached('/attendance/history')).toBeUndefined();
    expect(getCached('/me/workspace')).toBeUndefined();
  });
  it('bypasses cache when skipCache option is provided', async () => {
    setCached('/payroll/periods', { items: ['old'] });
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ items: ['fresh'] }), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);

    const result = await api<{ items: string[] }>('/payroll/periods', { skipCache: true });
    expect(result.items[0]).toBe('fresh');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(getCached<{ items: string[] }>('/payroll/periods')?.items[0]).toBe('fresh');
  });
});

