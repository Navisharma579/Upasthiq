import { buildApp } from '../../../apps/api/src/app.js';
import { Store, emptyState } from '../../../apps/api/src/store.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

let app: any = null;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!app) {
    const mongoUri = process.env.MONGO_URI || 'mongodb+srv://navartansharma41_db_user:q9MHZ$u8XgK3C37@cluster0.a094wt.mongodb.net/?appName=Cluster0';
    const store = await Store.openMongo(mongoUri, async () => emptyState());
    
    app = await buildApp({
      store,
      mode: 'production',
      demoMode: false,
      mfaEncryptionKey: process.env.MFA_ENCRYPTION_KEY,
      webOrigin: process.env.WEB_ORIGIN ?? 'https://upasthiq-bxdp-git-master-navisharma579s-projects.vercel.app'
    });
    
    await app.ready();
  }
  
  app.server.emit('request', req, res);
}
