import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBootstrapState } from '../src/bootstrap.js';

if (process.env.NODE_ENV === 'production') throw new Error('This reset is restricted to local development.');
if (!process.argv.includes('--confirm-reset')) throw new Error('Reset requires --confirm-reset and an explicit user-approved local database reset.');
const email = process.env.UPASTHIQ_BOOTSTRAP_EMAIL;
const password = process.env.UPASTHIQ_BOOTSTRAP_PASSWORD;
if (!email || !password) throw new Error('Set UPASTHIQ_BOOTSTRAP_EMAIL and UPASTHIQ_BOOTSTRAP_PASSWORD for this process.');
const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = resolve(apiRoot, 'data/development.json');
if (!file.startsWith(`${apiRoot}\\`) && !file.startsWith(`${apiRoot}/`)) throw new Error('Reset path is outside the API workspace.');
await mkdir(dirname(file), { recursive: true });
const lockPath = `${file}.lock`;
try {
  const pid = Number((await readFile(lockPath, 'utf8')).trim());
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('Invalid lock file; inspect it before resetting.');
  try { process.kill(pid, 0); throw new Error(`API process ${pid} is running. Stop it before resetting.`); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    await unlink(lockPath); // Only a verified dead process lock, never a live store.
  }
} catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
const lock = await open(lockPath, 'wx', 0o600);
try {
  await lock.writeFile(String(process.pid));
  const state = await createBootstrapState(email, password);
  const temporary = `${file}.reset.tmp`;
  const output = await open(temporary, 'w', 0o600);
  try { await output.writeFile(JSON.stringify(state, null, 2)); await output.sync(); }
  finally { await output.close(); }
  await rename(temporary, file);
  console.log('Local database reset: 1 company, 1 Super Admin, 0 employees, 0 previous sessions and 0 attendance records.');
} finally { await lock.close(); await unlink(lockPath); }
