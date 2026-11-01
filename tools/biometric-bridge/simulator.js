/**
 * Biometric Attendance Machine Simulator for Upasthiq
 * 
 * Simulates Face Recognition and Fingerprint Scanners (eSSL, ZKTeco, Hikvision).
 * Usage:
 *   node simulator.js               (Interactive Menu)
 *   node simulator.js --auto        (Automated Test Sequence)
 *   node simulator.js <CODE> <TYPE> (e.g. node simulator.js SA-001 FACE)
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'config.json');
let config = {
  upasthiqApiUrl: 'http://localhost:3000/v1/attendance/biometric-punch',
  apiKey: 'upasthiq_biometric_secret_key',
  device: { id: 'SIMULATOR-01', name: 'Virtual Biometric Scanner' }
};

if (fs.existsSync(configPath)) {
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    console.warn('⚠️ Could not parse config.json, using defaults.');
  }
}

async function sendPunch({ employeeCode, verificationType = 'FACE', punchType = 'auto', deviceName, note }) {
  const url = config.upasthiqApiUrl;
  const payload = {
    employeeCode: String(employeeCode).trim(),
    verificationType,
    punchType,
    deviceId: config.device?.id || 'SIMULATOR-01',
    deviceName: deviceName || config.device?.name || 'Virtual Biometric Terminal',
    timestamp: new Date().toISOString(),
    apiKey: config.apiKey,
    companyId: config.companyId || undefined,
    note: note || `Biometric simulation (${verificationType})`
  };

  console.log(`\n📡 [PUNCH] Sending ${verificationType} punch for employee "${employeeCode}" to ${url}...`);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();

    if (res.ok) {
      if (data.duplicateIgnored) {
        console.log(`🟡 [IGNORED] Anti-bounce filter active: Repeat scan within 45s ignored.`);
        console.log(`   Message: ${data.message}`);
      } else {
        const icon = data.action === 'PUNCH_IN' ? '🟢 [PUNCH IN]' : '🔴 [PUNCH OUT]';
        console.log(`${icon} Success!`);
        console.log(`   Action:       ${data.action}`);
        console.log(`   Employee:     ${data.employee?.firstName} ${data.employee?.lastName} (${data.employee?.employeeCode})`);
        console.log(`   Department:   ${data.employee?.department || 'N/A'}`);
        console.log(`   Method:       ${data.verificationType}`);
        console.log(`   Message:      ${data.message}`);
        if (data.punch?.receiptToken) {
          console.log(`   Receipt:      ${data.punch.receiptToken}`);
        }
      }
      return data;
    } else {
      console.error(`❌ [ERROR ${res.status}] ${data.message || data.code || 'Punch failed'}`);
      return null;
    }
  } catch (err) {
    console.error(`❌ [CONNECTION FAILED] Could not reach Upasthiq API at ${url}`);
    console.error(`   Make sure the Upasthiq backend server is running (e.g. npm run dev -w @upasthiq/api)`);
    console.error(`   Detail: ${err.message}`);
    return null;
  }
}

async function runAutoDemo() {
  console.log('========================================================');
  console.log('🤖 Starting Automated Biometric Simulation Test');
  console.log('========================================================');

  const testCode = 'SA-001';

  console.log(`\n--- Step 1: FACE recognition punch-in for ${testCode} ---`);
  await sendPunch({ employeeCode: testCode, verificationType: 'FACE', punchType: 'in' });

  console.log(`\n--- Step 2: Immediate repeat scan (Anti-bounce test) ---`);
  await sendPunch({ employeeCode: testCode, verificationType: 'FACE', punchType: 'auto' });

  console.log('\n⏳ Waiting 3 seconds before punch-out...');
  await new Promise(r => setTimeout(r, 3000));

  console.log(`\n--- Step 3: FINGERPRINT recognition punch-out for ${testCode} ---`);
  await sendPunch({ employeeCode: testCode, verificationType: 'FINGERPRINT', punchType: 'out' });

  console.log('\n========================================================');
  console.log('✅ Automated test sequence completed!');
  console.log('========================================================');
}

async function runInteractiveMenu() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  const prompt = (query) => new Promise(resolve => rl.question(query, resolve));

  console.log('==============================================================');
  console.log('      UPASTHIQ BIOMETRIC MACHINE SIMULATOR (FACE & FINGERPRINT)');
  console.log('==============================================================');
  console.log(`Target Upasthiq API: ${config.upasthiqApiUrl}`);
  console.log('Simulating hardware events from ZKTeco / eSSL / Hikvision device.\n');

  while (true) {
    console.log('\n[Select Option]:');
    console.log('  1. Simulate FACE Punch-In / Punch-Out');
    console.log('  2. Simulate FINGERPRINT Punch-In / Punch-Out');
    console.log('  3. Run Automated Face + Fingerprint Demo Test');
    console.log('  4. Change Target API URL');
    console.log('  5. Exit');

    const choice = (await prompt('\nEnter option (1-5): ')).trim();

    if (choice === '1' || choice === '2') {
      const vType = choice === '1' ? 'FACE' : 'FINGERPRINT';
      const codeInput = (await prompt(`Enter Employee Code (e.g. SA-001, UP-001, or 1) [Default: SA-001]: `)).trim() || 'SA-001';
      const pTypeInput = (await prompt('Punch type (auto / in / out) [Default: auto]: ')).trim() || 'auto';

      await sendPunch({
        employeeCode: codeInput,
        verificationType: vType,
        punchType: pTypeInput
      });
    } else if (choice === '3') {
      await runAutoDemo();
    } else if (choice === '4') {
      const newUrl = (await prompt(`Enter new Upasthiq API URL [current: ${config.upasthiqApiUrl}]: `)).trim();
      if (newUrl) {
        config.upasthiqApiUrl = newUrl;
        console.log(`✅ Target URL updated to: ${newUrl}`);
      }
    } else if (choice === '5' || choice.toLowerCase() === 'exit' || choice.toLowerCase() === 'q') {
      console.log('\nExiting simulator. Have a great day!');
      rl.close();
      break;
    } else {
      console.log('Invalid choice. Please select 1 to 5.');
    }
  }
}

// CLI argument handling
const args = process.argv.slice(2);
if (args.includes('--auto')) {
  runAutoDemo();
} else if (args.length >= 1) {
  const code = args[0];
  const type = (args[1] || 'FACE').toUpperCase();
  const pType = args[2] || 'auto';
  sendPunch({ employeeCode: code, verificationType: type, punchType: pType });
} else {
  runInteractiveMenu();
}
