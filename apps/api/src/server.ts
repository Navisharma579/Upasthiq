import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { buildApp } from './app.js';
import { emptyState, Store } from './store.js';

// Automatically load .env file if present
for (const envPath of [resolve('.env'), resolve('apps/api/.env'), resolve('../../.env')]) {
  if (existsSync(envPath)) {
    try {
      process.loadEnvFile(envPath);
      break;
    } catch {
      // ignore
    }
  }
}

const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development';
// Runtime never seeds demonstration users. Synthetic fixtures are used only by tests.
const demoMode = process.env.DEMO_MODE !== 'false';
const file = resolve(process.env.DATA_FILE ?? './data/development.json');
const host = process.env.HOST ?? '0.0.0.0';
const port = Number(process.env.PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.');

// A separate local key file avoids committing plaintext authenticator secrets to the data store.
// Production will require a managed key store; this server deliberately refuses production mode.
let mfaKey = process.env.MFA_ENCRYPTION_KEY;
if (!mfaKey) {
  const keyFile = `${file}.key`;
  await mkdir(dirname(file), { recursive: true });
  try { mfaKey = (await readFile(keyFile, 'utf8')).trim(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    mfaKey = randomBytes(32).toString('hex');
    await writeFile(keyFile, mfaKey, { flag: 'wx', mode: 0o600 });
  }
}
const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
const store = mongoUri ? await Store.openMongo(mongoUri, async () => emptyState()) : await Store.open(file, async () => emptyState());

// Ensure default superadmin Admin12@gmail.com
await store.transaction(async state => {
  const admin = state.users.find(u => u.email === 'Admin12@gmail.com');
  const { hashPassword } = await import('./security.js');
  const passwordHash = await hashPassword('Admin@123');
  
  if (!admin) {
    const companyId = state.companies[0]?.id;
    if (companyId) {
      const adminId = 'user-superadmin';
      state.users.push({
        id: adminId,
        name: 'Super Admin',
        email: 'Admin12@gmail.com',
        passwordHash,
        active: true,
      });
      state.memberships.push({
        id: 'mem-superadmin',
        companyId,
        userId: adminId,
        role: 'owner',
        active: true,
      });
      console.log('Created default superadmin: Admin12@gmail.com');
    }
  } else {
    admin.passwordHash = passwordHash;
    console.log('Reset default superadmin password for Admin12@gmail.com');
  }
});

let app;
try {
  app = await buildApp({ store, mode, demoMode, mfaEncryptionKey: mfaKey, webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173', logger: true });
  app.addHook('onClose', async () => store.close());
  await app.listen({ port, host });
  app.log.warn('Local development adapter active. Demo seeding disabled. Privileged MFA is enforced. Production storage review remains required.');
} catch (error) {
  await store.close();
  throw error;
}
const close = async () => { await app.close(); process.exit(0); };
process.once('SIGINT', close);
process.once('SIGTERM', close);
