import type { ApiErrorBody } from '@upasthiq/contracts';
let csrfToken = '';
export const setCsrfToken = (token: string) => { csrfToken = token; };
export class ApiError extends Error {
  constructor(public status: number, public body: ApiErrorBody) { super(body.message); }
}
export async function api<T>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let response: Response;
  try {
    response = await fetch(`/v1${path}`, { method, headers, credentials: 'include', body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: options.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error('Unable to reach Upasthiq. Check that the API is running and try again.', { cause: error });
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const defaultMsg = [500, 502, 503, 504].includes(response.status)
      ? 'Backend service is unavailable. Check that the API server is running on port 4000.'
      : `Request failed (${response.status}). Please try again.`;
    throw new ApiError(response.status, data?.message ? data : { code: 'REQUEST_FAILED', message: defaultMsg, requestId: '' });
  }
  return data as T;
}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';
