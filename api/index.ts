import type { IncomingMessage, ServerResponse } from 'node:http';

let handlerPromise: Promise<(request: IncomingMessage, response: ServerResponse) => Promise<void>> | undefined;

function loadHandler() {
  return import('../apps/web/server/handler.js').then(({ createHandler }) => createHandler(async () => {
    const [{ buildApp }, { Store, emptyState }, { deploymentConfig }] = await Promise.all([
      import('../apps/api/src/app.js'), import('../apps/api/src/store.js'), import('../apps/web/server/config.js'),
    ]);
    const config = deploymentConfig(process.env);
    const store = await Store.openMongo(config.mongoUri, async () => emptyState());
    try {
      const app = await buildApp({ store, mode: 'production', demoMode: process.env.UPASTHIQ_DEMO === 'true', mfaEncryptionKey: config.mfaEncryptionKey, webOrigin: config.webOrigin });
      await app.ready();
      return app;
    } catch (error) { await store.close(); throw error; }
  }));
}

export default async function (request: IncomingMessage, response: ServerResponse) {
  handlerPromise ??= loadHandler().catch(error => { handlerPromise = undefined; throw error; });
  return (await handlerPromise)(request, response);
}
