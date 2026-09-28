import { buildApp } from '../apps/api/src/app.js';
import { createSeedStore } from '../apps/api/src/seed.js';

async function start() {
  const app = await buildApp({ store: await createSeedStore(), demoMode: true, webOrigin: 'http://127.0.0.1:5173' });
  await app.listen({ host: '127.0.0.1', port: 4000 });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => { void app.close().then(() => process.exit(0)); });
  }
}

void start();
