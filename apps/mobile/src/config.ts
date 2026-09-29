export const PRODUCTION_ORIGIN = 'https://upasthiq.vercel.app';

export function resolveApiUrl(configured?: string, development = false): string {
  const url = new URL(configured?.trim() || `${PRODUCTION_ORIGIN}/v1`);
  if (url.username || url.password || url.search || url.hash || !['', '/', '/v1', '/v1/'].includes(url.pathname)) {
    throw new Error('Use your workspace HTTPS address, optionally ending in /v1.');
  }
  if (url.protocol !== 'https:' && !(development && url.protocol === 'http:')) {
    throw new Error('Installed apps require an HTTPS workspace address.');
  }
  if (!development && /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(url.hostname)) {
    throw new Error('Installed apps cannot use a local or emulator backend.');
  }
  return `${url.origin}/v1`;
}
