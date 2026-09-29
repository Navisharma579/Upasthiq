export function deploymentConfig(env: NodeJS.ProcessEnv) {
  const mongoUri = env.MONGODB_URI || env.MONGO_URI;
  if (!mongoUri) throw new Error('MONGODB_URI or MONGO_URI must be configured.');
  const mfaEncryptionKey = env.MFA_ENCRYPTION_KEY;
  if (!mfaEncryptionKey || !/^[a-f\d]{64}$/i.test(mfaEncryptionKey)) {
    throw new Error('MFA_ENCRYPTION_KEY must contain 64 hexadecimal characters.');
  }
  const hostname = env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL;
  const configuredOrigin = env.WEB_ORIGIN || (hostname ? `https://${hostname}` : undefined);
  if (!configuredOrigin) throw new Error('WEB_ORIGIN must be configured.');
  const origin = new URL(configuredOrigin);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('WEB_ORIGIN must be an HTTPS origin without a path.');
  }
  return { mongoUri, mfaEncryptionKey, webOrigin: origin.origin };
}
