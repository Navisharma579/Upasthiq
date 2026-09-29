import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';

const ROUTE_PARAMETER = '__upasthiq_route';

/** Vercel can deliver the original URL or the internal rewrite destination. */
export function apiRequestUrl(raw: string): string {
  const url = new URL(raw, 'http://upasthiq.internal');
  const routes = url.searchParams.getAll(ROUTE_PARAMETER);
  const path = url.pathname.startsWith('/v1/') ? url.pathname : routes.length === 1 ? routes[0] : '';
  if (!/^\/v1\/[A-Za-z0-9/_%.-]+$/.test(path) || path.includes('..') || /%2e|%2f|%5c/i.test(path)) {
    throw new Error('Invalid API route');
  }
  url.searchParams.delete(ROUTE_PARAMETER);
  const query = url.searchParams.toString();
  return `${path}${query ? `?${query}` : ''}`;
}

export function createHandler(loadApp: () => Promise<FastifyInstance>) {
  let appPromise: Promise<FastifyInstance> | undefined;
  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    try { request.url = apiRequestUrl(request.url ?? ''); }
    catch {
      response.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ code: 'NOT_FOUND', message: 'API route not found.' }));
      return;
    }
    let app: FastifyInstance;
    try {
      appPromise ??= loadApp().catch(error => { appPromise = undefined; throw error; });
      app = await appPromise;
    } catch {
      console.error('Upasthiq API initialization failed. Check database connectivity and required deployment environment variables.');
      response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.' }));
      return;
    }
    await new Promise<void>((resolve, reject) => {
      response.once('finish', resolve);
      response.once('close', resolve);
      response.once('error', reject);
      app.server.emit('request', request, response);
    });
  };
}
