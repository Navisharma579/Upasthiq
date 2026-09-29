import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequestUrl, createHandler } from './handler';
import { deploymentConfig } from './config';

const servers: Server[] = [];
const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  })));
  await Promise.all(apps.splice(0).map(app => app.close()));
  vi.restoreAllMocks();
});

async function serve(load: () => Promise<FastifyInstance>) {
  const handler = createHandler(load);
  const server = createServer((request, response) => { void handler(request, response); });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function fixture() {
  const app = Fastify();
  apps.push(app);
  app.get('/v1/health/live', async () => ({ status: 'ok' }));
  app.post('/v1/auth/login', async request => ({ body: request.body, query: request.query }));
  await app.ready();
  return app;
}

describe('Vercel deployment boundary', () => {
  it('preserves original API routes and query values', () => {
    expect(apiRequestUrl('/v1/employees?search=First+Last&page=2')).toBe('/v1/employees?search=First+Last&page=2');
  });

  it('restores internally rewritten paths without leaking the routing query into API validation', () => {
    expect(apiRequestUrl('/api/index?__upasthiq_route=/v1/employees&page=2')).toBe('/v1/employees?page=2');
    expect(() => apiRequestUrl('/api/index')).toThrow();
    expect(() => apiRequestUrl('/api/index?__upasthiq_route=/v1/auth/me&__upasthiq_route=/v1/admins')).toThrow();
    expect(() => apiRequestUrl('/api/index?__upasthiq_route=https://example.com')).toThrow();
    expect(() => apiRequestUrl('/api/index?__upasthiq_route=/v1/%2e%2e/admin')).toThrow();
  });

  it('forwards GET, POST bodies and query values to Fastify and initializes once', async () => {
    const load = vi.fn(fixture);
    const base = await serve(load);
    const responses = await Promise.all([
      fetch(`${base}/api/index?__upasthiq_route=/v1/health/live`),
      fetch(`${base}/v1/health/live`),
    ]);
    for (const response of responses) expect(await response.json()).toEqual({ status: 'ok' });
    const response = await fetch(`${base}/api/index?__upasthiq_route=/v1/auth/login&client=web`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'test@example.test' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ body: { email: 'test@example.test' }, query: { client: 'web' } });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('returns a safe 503 on startup failure and retries the next request', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.fn().mockRejectedValueOnce(new Error('private-database-password')).mockImplementationOnce(fixture);
    const base = await serve(load);
    const failed = await fetch(`${base}/v1/health/live`);
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain('private-database-password');
    expect(JSON.stringify(log.mock.calls)).not.toContain('private-database-password');
    expect((await fetch(`${base}/v1/health/live`)).status).toBe(200);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not initialize the database for an invalid entrypoint route', async () => {
    const load = vi.fn(fixture);
    const base = await serve(load);
    expect((await fetch(`${base}/api/index`)).status).toBe(404);
    expect(load).not.toHaveBeenCalled();
  });

  it('requires environment configuration and supports the existing database variable name', () => {
    expect(() => deploymentConfig({})).toThrow('MONGODB_URI');
    expect(() => deploymentConfig({ MONGO_URI: 'mongodb://localhost/test' })).toThrow('MFA_ENCRYPTION_KEY');
    const env = { MONGO_URI: 'mongodb://localhost/test', MFA_ENCRYPTION_KEY: 'a'.repeat(64), VERCEL_PROJECT_PRODUCTION_URL: 'upasthiq.example.com' };
    expect(deploymentConfig(env).webOrigin).toBe('https://upasthiq.example.com');
    expect(deploymentConfig({ ...env, MONGODB_URI: 'mongodb://localhost/preferred' }).mongoUri).toBe('mongodb://localhost/preferred');
    expect(() => deploymentConfig({ ...env, WEB_ORIGIN: 'http://localhost:5173' })).toThrow('HTTPS');
    expect(() => deploymentConfig({ ...env, WEB_ORIGIN: 'https://example.com/path' })).toThrow('HTTPS');
  });
});
