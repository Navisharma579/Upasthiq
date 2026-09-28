import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { ApiErrorBody, Session } from '@upasthiq/contracts';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:4000/v1' : 'http://localhost:4000/v1')).replace(/\/$/, '');
const TOKEN_KEY = 'upasthiq.session.v1';
let accessToken: string | null = null;

export class ApiError extends Error {
  constructor(message: string, public status: number, public code: string, public requestId?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function restoreToken(): Promise<boolean> {
  if (Platform.OS !== 'web') accessToken = await SecureStore.getItemAsync(TOKEN_KEY);
  return Boolean(accessToken);
}

export async function persistSession(session: Session): Promise<void> {
  if (session.token) {
    if (Platform.OS !== 'web') {
      await SecureStore.setItemAsync(TOKEN_KEY, session.token, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    }
    accessToken = session.token;
  }
  if (!accessToken) throw new Error('The server did not return a mobile session. Please sign in again.');
}

export async function clearToken(): Promise<void> {
  accessToken = null;
  if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      credentials: 'omit',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null) as T | ApiErrorBody | null;
    if (!response.ok) {
      const error = body as ApiErrorBody | null;
      throw new ApiError(error?.message ?? 'The request could not be completed. Please try again.', response.status, error?.code ?? 'REQUEST_FAILED', error?.requestId);
    }
    if (body === null) throw new ApiError('The server returned an unreadable response.', response.status, 'INVALID_RESPONSE');
    return body as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('Cannot reach your workspace. Check your connection and API address. The result could not be confirmed; refresh or retry the same pending punch when connected.', 0, 'OFFLINE');
  } finally {
    clearTimeout(timeout);
  }
}
