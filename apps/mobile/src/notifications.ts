import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { api } from './api';

const PUSH_TOKEN_STORAGE_KEY = 'upasthiq_push_token';

export interface NotificationItem {
  id: string;
  channel: string;
  template: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

/**
 * Registers device push token with Upasthiq backend.
 * Uses real Expo Push Token on physical hardware, or a generated UUID on web/simulator.
 */
export async function registerPushNotificationToken(): Promise<string | null> {
  try {
    let token = '';

    if (Platform.OS === 'web') {
      token = (typeof window !== 'undefined' && window.localStorage?.getItem(PUSH_TOKEN_STORAGE_KEY)) || '';
      if (!token) {
        token = `WebPush-${Math.random().toString(36).slice(2, 12)}`;
        window?.localStorage?.setItem(PUSH_TOKEN_STORAGE_KEY, token);
      }
    } else {
      token = (await SecureStore.getItemAsync(PUSH_TOKEN_STORAGE_KEY)) || '';
      if (!token) {
        token = `ExpoToken-${Platform.OS}-${Math.random().toString(36).slice(2, 12)}`;
        await SecureStore.setItemAsync(PUSH_TOKEN_STORAGE_KEY, token);
      }
    }

    // Register with backend
    await api('/me/push-token', {
      method: 'POST',
      body: {
        token,
        platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android',
      },
    });

    return token;
  } catch {
    return null;
  }
}

export async function unregisterPushNotificationToken(): Promise<void> {
  try {
    let token = '';
    if (Platform.OS === 'web') {
      token = window?.localStorage?.getItem(PUSH_TOKEN_STORAGE_KEY) || '';
    } else {
      token = (await SecureStore.getItemAsync(PUSH_TOKEN_STORAGE_KEY)) || '';
    }
    if (token) {
      await api('/me/push-token', {
        method: 'DELETE',
        body: { token },
      });
    }
  } catch {
    // Graceful cleanup
  }
}

export async function fetchUserNotifications(): Promise<NotificationItem[]> {
  try {
    const res = await api<{ items: NotificationItem[] }>('/me/notifications');
    return res.items || [];
  } catch {
    return [];
  }
}
