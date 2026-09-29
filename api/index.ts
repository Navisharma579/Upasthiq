export default async function (request: any, response: any) {
  const { createHandler } = await import('../apps/web/server/handler.js');
  
  const handler = createHandler(async () => {
    const { buildApp } = await import('../apps/api/src/app.js');
    const { Store, emptyState } = await import('../apps/api/src/store.js');
    const { deploymentConfig } = await import('../apps/web/server/config.js');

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

  return handler(request, response);
}
