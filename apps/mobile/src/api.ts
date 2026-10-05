import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { ApiErrorBody, Session } from '@upasthiq/contracts';
import { resolveApiUrl } from './config';

export const API_URL = resolveApiUrl(process.env.EXPO_PUBLIC_API_URL, typeof __DEV__ !== 'undefined' && __DEV__);
const TOKEN_KEY = 'upasthiq.session.v1';
let accessToken: string | null = null;

export class ApiError extends Error {
  constructor(message: string, public status: number, public code: string, public requestId?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

interface CacheEntry<T = unknown> {
  data: T;
  timestamp: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

export function getCached<T>(path: string): T | undefined {
  const entry = memoryCache.get(path);
  return entry ? (entry.data as T) : undefined;
}

export function setCached<T>(path: string, data: T): void {
  memoryCache.set(path, {
    data,
    timestamp: Date.now(),
  });
}

export function invalidateCache(pattern?: string | RegExp): void {
  if (!pattern) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (typeof pattern === 'string' ? key.startsWith(pattern) : pattern.test(key)) {
      memoryCache.delete(key);
    }
  }
}

export function clearCache(): void {
  memoryCache.clear();
  inFlightRequests.clear();
}

function autoInvalidate(path: string, method?: string) {
  const m = (method || 'GET').toUpperCase();
  if (m === 'GET') return;

  if (path.startsWith('/attendance')) {
    invalidateCache('/attendance');
    invalidateCache('/me/workspace');
    invalidateCache('/me/activity');
  } else if (path.startsWith('/leaves')) {
    invalidateCache('/leaves');
    invalidateCache('/me/workspace');
  } else if (path.startsWith('/payroll')) {
    invalidateCache('/payroll');
  } else if (path.startsWith('/employees') || path.startsWith('/me/profile')) {
    invalidateCache('/employees');
    invalidateCache('/me/workspace');
    invalidateCache('/me/profile');
  } else if (path.startsWith('/announcements')) {
    invalidateCache('/announcements');
  } else if (path.startsWith('/assets')) {
    invalidateCache('/assets');
  } else if (path.startsWith('/helpdesk')) {
    invalidateCache('/helpdesk');
  } else if (path.startsWith('/regularization')) {
    invalidateCache('/regularization');
    invalidateCache('/attendance');
    invalidateCache('/me/workspace');
  } else if (path.startsWith('/tax')) {
    invalidateCache('/tax');
  } else if (path.startsWith('/auth/logout')) {
    clearCache();
  } else {
    const root = '/' + path.split('/')[1];
    invalidateCache(root);
  }
}

const SESSION_CACHE_KEY = 'upasthiq.session.cache.v1';

export async function restoreToken(): Promise<boolean> {
  if (Platform.OS !== 'web') accessToken = await SecureStore.getItemAsync(TOKEN_KEY);
  return Boolean(accessToken);
}

export async function restoreSessionCache(): Promise<Session | null> {
  const cached = getCached<Session>('/auth/me');
  if (cached) return cached;
  if (Platform.OS !== 'web') {
    try {
      const stored = await SecureStore.getItemAsync(SESSION_CACHE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Session;
        if (parsed?.user?.id) {
          setCached('/auth/me', parsed);
          return parsed;
        }
      }
    } catch {}
  }
  return null;
}

export async function persistSession(session: Session): Promise<void> {
  if (session.token) {
    if (Platform.OS !== 'web') {
      await SecureStore.setItemAsync(TOKEN_KEY, session.token, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
      try {
        await SecureStore.setItemAsync(SESSION_CACHE_KEY, JSON.stringify(session), {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
      } catch {}
    }
    accessToken = session.token;
    setCached('/auth/me', session);
  }
  if (!accessToken) throw new Error('The server did not return a mobile session. Please sign in again.');
}

export async function clearToken(): Promise<void> {
  accessToken = null;
  clearCache();
  if (Platform.OS !== 'web') {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    try { await SecureStore.deleteItemAsync(SESSION_CACHE_KEY); } catch {}
  }
}

export interface ApiOptions {
  method?: string;
  body?: unknown;
  skipCache?: boolean;
  maxAgeMs?: number;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const isGet = method === 'GET';

  // 1. Instant cache hit for GET requests
  if (isGet && !options.skipCache) {
    const cached = memoryCache.get(path);
    if (cached) {
      const age = Date.now() - cached.timestamp;
      const maxAge = options.maxAgeMs ?? 30000;
      if (age < maxAge) {
        return cached.data as T;
      }
      // If stale, return cached data immediately and revalidate in background
      void fetchAndCache<T>(path, options).catch(() => {});
      return cached.data as T;
    }
  }

  // 2. In-flight request deduplication for concurrent GETs
  if (isGet) {
    const existing = inFlightRequests.get(path);
    if (existing) {
      return existing as Promise<T>;
    }
    const requestPromise = fetchAndCache<T>(path, options).finally(() => {
      inFlightRequests.delete(path);
    });
    inFlightRequests.set(path, requestPromise);
    return requestPromise;
  }

  return fetchAndCache<T>(path, options);
}

async function fetchAndCache<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const isGet = method === 'GET';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(`${API_URL}${path}`, {
      method,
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
      const validation = error?.details ? Object.entries(error.details).map(([field, message]) => `${field}: ${message}`).join('\n') : '';
      throw new ApiError(validation || error?.message || 'The request could not be completed. Please try again.', response.status, error?.code ?? 'REQUEST_FAILED', error?.requestId);
    }

    if (response.status === 204) {
      autoInvalidate(path, method);
      return undefined as T;
    }

    if (body === null) {
      throw new ApiError('The server returned an unreadable response.', response.status, 'INVALID_RESPONSE');
    }

    const data = body as T;

    // Save to cache for GET, auto-invalidate for mutations
    if (isGet) {
      memoryCache.set(path, {
        data,
        timestamp: Date.now(),
      });
    } else {
      autoInvalidate(path, method);
    }

    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (controller.signal.aborted) throw new ApiError('Your workspace took too long to respond. Please try again.', 0, 'TIMEOUT');
    throw new ApiError('Cannot reach your workspace. Check your internet connection and verify that the API server is accessible.', 0, 'OFFLINE');
  } finally {
    clearTimeout(timeout);
  }
}

