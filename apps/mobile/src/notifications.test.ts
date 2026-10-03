import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

const mockStore: Record<string, string> = {};
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (key: string) => mockStore[key] || null),
  setItemAsync: vi.fn(async (key: string, val: string) => { mockStore[key] = val; }),
  deleteItemAsync: vi.fn(async (key: string) => { delete mockStore[key]; }),
}));

const apiCalls: Array<{ path: string; options?: any }> = [];
vi.mock('./api', () => ({
  api: vi.fn(async (path: string, options?: any) => {
    apiCalls.push({ path, options });
    if (path === '/me/notifications') {
      return { items: [{ id: 'notif-1', title: 'Test', body: 'Hello' }] };
    }
    return { ok: true };
  }),
}));

import { registerPushNotificationToken, unregisterPushNotificationToken, fetchUserNotifications } from './notifications';

describe('Mobile Push Notifications Client (notifications.ts)', () => {
  beforeEach(() => {
    apiCalls.length = 0;
    for (const k in mockStore) delete mockStore[k];
  });

  it('registers token on device and calls /me/push-token', async () => {
    const token = await registerPushNotificationToken();
    expect(token).toBeDefined();
    expect(token).toContain('ExpoToken-android-');

    expect(apiCalls).toHaveLength(1);
    expect(apiCalls[0].path).toBe('/me/push-token');
    expect(apiCalls[0].options.method).toBe('POST');
    expect(apiCalls[0].options.body.token).toBe(token);
    expect(apiCalls[0].options.body.platform).toBe('android');
  });

  it('unregisters token on logout via DELETE /me/push-token', async () => {
    // First register
    const token = await registerPushNotificationToken();
    expect(token).toBeDefined();
    apiCalls.length = 0;

    await unregisterPushNotificationToken();
    expect(apiCalls).toHaveLength(1);
    expect(apiCalls[0].path).toBe('/me/push-token');
    expect(apiCalls[0].options.method).toBe('DELETE');
    expect(apiCalls[0].options.body.token).toBe(token);
  });

  it('fetches in-app notifications successfully', async () => {
    const list = await fetchUserNotifications();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('notif-1');
  });
});
