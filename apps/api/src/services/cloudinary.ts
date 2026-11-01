import crypto from 'node:crypto';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function getCloudinaryConfig(): CloudinaryConfig | null {
  const url = process.env.CLOUDINARY_URL;
  if (url) {
    const match = url.match(/^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/);
    if (match) {
      return { apiKey: match[1], apiSecret: match[2], cloudName: match[3] };
    }
  }

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (cloudName && apiKey && apiSecret) {
    return { cloudName, apiKey, apiSecret };
  }

  return null;
}

export function isCloudinaryConfigured(): boolean {
  return getCloudinaryConfig() !== null;
}

/**
 * Uploads a base64 image data URL to Cloudinary and returns the secure CDN URL.
 * If Cloudinary is not configured or if upload fails, safely falls back to the original value.
 */
export async function uploadImageToCloudinary(
  base64OrUrl: string | undefined | null,
  folder = 'upasthiq/selfies'
): Promise<string | undefined> {
  if (!base64OrUrl) return undefined;
  
  // If it's already an http/https URL, return directly
  if (base64OrUrl.startsWith('http://') || base64OrUrl.startsWith('https://')) {
    return base64OrUrl;
  }

  const config = getCloudinaryConfig();
  if (!config) {
    return base64OrUrl;
  }

  try {
    const timestamp = Math.floor(Date.now() / 1000);
    // Parameters in alphabetical order: folder, timestamp
    const paramsToSign = `folder=${folder}&timestamp=${timestamp}${config.apiSecret}`;
    const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

    const response = await fetch(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file: base64OrUrl,
        folder,
        timestamp,
        api_key: config.apiKey,
        signature,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`[CLOUDINARY] Upload failed (${response.status}):`, errText);
      return base64OrUrl;
    }

    const data = await response.json() as { secure_url?: string; url?: string };
    const uploadedUrl = data.secure_url || data.url;
    if (uploadedUrl) {
      console.log(`[CLOUDINARY] Image uploaded successfully: ${uploadedUrl}`);
      return uploadedUrl;
    }
    return base64OrUrl;
  } catch (err) {
    console.error('[CLOUDINARY] Error during upload:', err);
    return base64OrUrl;
  }
}
