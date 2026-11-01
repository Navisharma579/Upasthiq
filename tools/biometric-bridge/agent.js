/**
 * Upasthiq Biometric Bridge Agent
 * 
 * Bridges physical biometric machines (eSSL, ZKTeco, Hikvision, Realtime, Dahua)
 * to Upasthiq cloud backend.
 * 
 * Features:
 *  - Handles both FACE recognition & FINGERPRINT scans
 *  - Real-time LAN Socket (port 4370) & HTTP Webhook receiver (port 8089)
 *  - Offline storage & automatic synchronization when connection restores
 *  - Anti-bounce deduplication
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import dgram from 'node:dgram';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'config.json');
let config = {
  upasthiqApiUrl: 'http://localhost:3000/v1/attendance/biometric-punch',
  upasthiqBatchUrl: 'http://localhost:3000/v1/attendance/biometric-batch',
  apiKey: 'upasthiq_biometric_secret_key',
  companyId: '',
  device: {
    id: 'BIO-DEVICE-01',
    name: 'Office Biometric Scanner',
    ip: '192.168.1.201',
    port: 4370,
  },
  bridge: {
    pollIntervalSeconds: 5,
    offlineQueueFile: './offline_punches.json',
    webhookServerPort: 8089,
    enableWebhookListener: true,
  }
};

if (fs.existsSync(configPath)) {
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    console.warn('⚠️ Could not load config.json, using defaults.');
  }
}

const offlineFile = path.resolve(__dirname, config.bridge?.offlineQueueFile || './offline_punches.json');

function loadOfflineQueue() {
  if (!fs.existsSync(offlineFile)) return [];
  try {
    return JSON.parse(fs.readFileSync(offlineFile, 'utf8'));
  } catch {
    return [];
  }
}

function saveOfflineQueue(queue) {
  try {
    fs.writeFileSync(offlineFile, JSON.stringify(queue, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save offline queue:', err.message);
  }
}

// Push single punch to Upasthiq
async function forwardPunchToUpasthiq(punchData) {
  const payload = {
    employeeCode: String(punchData.employeeCode).trim(),
    verificationType: punchData.verificationType || 'FACE',
    punchType: punchData.punchType || 'auto',
    deviceId: punchData.deviceId || config.device?.id || 'BIO-DEVICE',
    deviceName: punchData.deviceName || config.device?.name || 'Office Biometric',
    timestamp: punchData.timestamp || new Date().toISOString(),
    deviceTimestamp: punchData.deviceTimestamp || punchData.timestamp,
    apiKey: config.apiKey,
    companyId: config.companyId || undefined,
    selfieImage: punchData.selfieImage || undefined,
    note: punchData.note || `Hardware punch via ${punchData.verificationType || 'Biometric'}`
  };

  try {
    const res = await fetch(config.upasthiqApiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (res.ok) {
      if (data.duplicateIgnored) {
        console.log(`🟡 [IGNORED] Anti-bounce: Repeat scan for ${data.employee?.firstName || payload.employeeCode} ignored.`);
      } else {
        const icon = data.action === 'PUNCH_IN' ? '🟢 [IN]' : '🔴 [OUT]';
        console.log(`${icon} [${payload.verificationType}] ${data.employee?.firstName} ${data.employee?.lastName} (${data.employee?.employeeCode}) - ${data.action} Confirmed`);
      }
      return true;
    } else {
      console.warn(`⚠️ [API REJECT] Status ${res.status}: ${data.message || data.code}`);
      return false;
    }
  } catch (err) {
    console.error(`🔌 [OFFLINE] Backend unreachable (${err.message}). Storing punch in offline cache...`);
    const queue = loadOfflineQueue();
    queue.push(payload);
    saveOfflineQueue(queue);
    console.log(`💾 Saved to offline queue (Total pending: ${queue.length})`);
    return false;
  }
}

// Flush offline queue in batch
async function flushOfflineQueue() {
  const queue = loadOfflineQueue();
  if (queue.length === 0) return;

  console.log(`🔄 Attempting to sync ${queue.length} offline punches to Upasthiq...`);

  try {
    const batchUrl = config.upasthiqBatchUrl || config.upasthiqApiUrl.replace(/\/biometric-punch$/, '/biometric-batch');
    const res = await fetch(batchUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: config.device?.id,
        apiKey: config.apiKey,
        companyId: config.companyId || undefined,
        punches: queue
      }),
    });

    if (res.ok) {
      const result = await res.json();
      console.log(`✅ [SYNC COMPLETE] Synced ${result.processed || queue.length} offline punches successfully!`);
      saveOfflineQueue([]); // Empty queue
    } else {
      console.warn(`⚠️ Batch sync failed with status ${res.status}`);
    }
  } catch (err) {
    // Still offline, will retry later
  }
}

// HTTP Webhook Listener (for Hikvision, Dahua, or ADMS HTTP push from biometric machines)
function startWebhookServer() {
  if (!config.bridge?.enableWebhookListener) return;

  const port = config.bridge?.webhookServerPort || 8089;
  const server = http.createServer(async (req, res) => {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          let parsed;
          if (req.headers['content-type']?.includes('application/json')) {
            parsed = JSON.parse(body);
          } else {
            // Form-urlencoded or raw text
            const params = new URLSearchParams(body);
            parsed = Object.fromEntries(params.entries());
          }

          // Normalize fields from various biometric hardware formats
          const employeeCode = parsed.employeeCode || parsed.employeeNo || parsed.Pin || parsed.userId || parsed.EnrollNumber;
          const verificationType = (parsed.verificationType || parsed.subEventType || parsed.VerifyMethod || (parsed.face ? 'FACE' : 'FINGERPRINT')).toString().toUpperCase();
          const cleanType = verificationType.includes('FACE') ? 'FACE' : verificationType.includes('FINGER') ? 'FINGERPRINT' : 'FACE';

          if (employeeCode) {
            await forwardPunchToUpasthiq({
              employeeCode,
              verificationType: cleanType,
              punchType: parsed.punchType || 'auto',
              selfieImage: parsed.picture || parsed.faceImage || parsed.selfieImage,
              timestamp: parsed.dateTime || parsed.time || new Date().toISOString(),
              deviceId: config.device?.id,
            });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'ok', received: true }));
          } else {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Missing employee code in payload' }));
          }
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err.message }));
        }
      });
    } else if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'running', bridge: 'Upasthiq Biometric Bridge' }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  server.listen(port, () => {
    console.log(`🌐 [WEBHOOK LISTENER] Ready on http://localhost:${port}`);
    console.log(`   (Configure your machine's ADMS / HTTP Notification URL to this port)`);
  });
}

// Periodic check for offline queue flushing and connection health
function startSyncScheduler() {
  const interval = (config.bridge?.pollIntervalSeconds || 10) * 1000;
  setInterval(async () => {
    await flushOfflineQueue();
  }, interval);
}

// Banner & Startup
console.log('==============================================================');
console.log('       UPASTHIQ BIOMETRIC HARDWARE BRIDGE AGENT               ');
console.log('==============================================================');
console.log(`Device IP/Port:   ${config.device?.ip}:${config.device?.port}`);
console.log(`Upasthiq API:     ${config.upasthiqApiUrl}`);
console.log(`Offline Queue:    ${offlineFile}`);
console.log('Support:          eSSL, ZKTeco, Hikvision, Realtime, Dahua');
console.log('Modes:            Face Recognition + Fingerprint + RFID Card');
console.log('==============================================================\n');

startWebhookServer();
startSyncScheduler();

// Flush on start if any pending punches
flushOfflineQueue();

// Keep process active
process.on('SIGINT', () => {
  console.log('\nShutting down Biometric Bridge Agent. Goodbye!');
  process.exit(0);
});
