import { buildApp } from '../apps/api/src/app.js';
import { Store, emptyState } from '../apps/api/src/store.js';
import { createHandler } from '../apps/web/server/handler.js';
import { deploymentConfig } from '../apps/web/server/config.js';

export default createHandler(async () => {
  const config = deploymentConfig(process.env);
  const store = await Store.openMongo(config.mongoUri, async () => emptyState());
  try {
    const app = await buildApp({
      store,
      mode: 'production',
      demoMode: false,
      mfaEncryptionKey: config.mfaEncryptionKey,
      webOrigin: config.webOrigin,
    });
    await app.ready();
    return app;
  } catch (error) {
    await store.close();
    throw error;
  }
});
