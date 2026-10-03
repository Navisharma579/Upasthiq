# Upasthiq Enterprise Deployment Guide

This document provides complete, production-grade instructions for deploying and running the **Upasthiq HRMS & Attendance Platform** across cloud hosting, Docker environments, and physical Android mobile devices.

---

## 1. System Architecture Overview

The Upasthiq platform is organized as a unified monorepo:
- **`apps/api`**: Fastify backend with REST API v1, JWT auth, TOTP MFA, GPS geofencing, shift roster engine, payroll with Indian tax deductions, automated schedulers, and push/email services.
- **`apps/web`**: React 19 + Vite single page application with modern responsive glassmorphism UI, employee self-service, admin control panel, recruitment ATS, asset management, and front-desk attendance kiosk.
- **`apps/mobile`**: React Native (Expo SDK 54, New Architecture, Hermes engine) mobile app with biometrics (Fingerprint/FaceID), offline punch queue, selfie verification, and push notifications.
- **`packages/contracts`**: Strongly typed shared TypeScript interfaces and models shared across API, Web, and Mobile.

---

## 2. Production Environment Variables (`.env`)

Create a `.env` file at the root or inject these environment variables into your production environment:

```ini
# --- Server Environment ---
NODE_ENV=production
PORT=4000
HOST=0.0.0.0
WEB_ORIGIN=https://your-domain.com

# --- Security & Cryptography ---
# 64-hexadecimal character key for AES-256-GCM encryption of MFA secrets
MFA_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef

# --- Database Storage ---
# Option A: MongoDB Atlas (Cloud) or Self-Hosted Replica Set
MONGO_URI=mongodb+srv://<username>:<password>@cluster0.example.mongodb.net/upasthiq?retryWrites=true&w=majority
# Option B: Local JSON Fallback (for lightweight / on-premise single instances)
DATA_FILE=./data/production.json
DEMO_MODE=false

# --- Email Notifications (SMTP / Resend / Webhook) ---
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=hr@yourcompany.com
SMTP_PASS=your-16-char-app-password
SMTP_FROM="Upasthiq HR <hr@yourcompany.com>"

# --- Mobile Push Notifications ---
# Optional: Expo Project ID or FCM service key for native mobile push dispatch
EXPO_PROJECT_ID=your-expo-project-id
```

---

## 3. Docker Deployment (Recommended for VPS / Cloud VMs)

Upasthiq includes pre-configured multi-stage production Dockerfiles and Docker Compose in `infrastructure/docker/`.

### Prerequisites
- Docker Engine 24+ and Docker Compose v2+ installed on your host (Ubuntu, Debian, CentOS, or Windows Server).

### Deploying with Docker Compose

1. **Clone the repository and enter the directory**:
   ```bash
   git clone https://github.com/Navisharma579/Upasthiq.git
   cd Upasthiq
   ```

2. **Configure your production environment variables**:
   ```bash
   cp .env.example .env
   # Edit .env with your production credentials
   nano .env
   ```

3. **Start the complete stack**:
   ```bash
   docker compose -f infrastructure/docker/docker-compose.yml up -d --build
   ```

4. **Verify running containers**:
   ```bash
   docker compose -f infrastructure/docker/docker-compose.yml ps
   ```

   - **Web Application**: Accessible at `http://<your-server-ip>:5173` (or port 80 behind an Nginx reverse proxy).
   - **Backend API**: Accessible at `http://<your-server-ip>:4000`.
   - **n8n Automation Engine**: Accessible at `http://<your-server-ip>:5678`.

---

## 4. Cloud Deployment (Vercel + MongoDB Atlas)

Upasthiq supports direct serverless deployment to **Vercel**:

1. **Vercel Project Settings**:
   - **Root Directory**: Leave blank (monorepo root).
   - **Framework Preset**: `Vite`.
   - **Build Command**: `npm run build`.
   - **Output Directory**: `dist`.
   - **Node.js Version**: `22.x` or `24.x`.

2. **Configure Environment Variables in Vercel Dashboard**:
   - `MONGO_URI`: Your MongoDB Atlas cluster connection string.
   - `MFA_ENCRYPTION_KEY`: 64-character hex key.
   - `WEB_ORIGIN`: Your production Vercel HTTPS domain (e.g. `https://upasthiq.vercel.app`).
   - `SMTP_USER` & `SMTP_PASS`: For email delivery.

3. **Deploy**:
   ```bash
   git push origin master
   ```
   Vercel will automatically trigger the build pipeline, compile contracts, typecheck, build the web SPA, and package the API serverless endpoints.

---

## 5. Mobile Application: Android Standalone APK Build & Distribution

For real employee smartphones, Upasthiq can be installed directly as a standalone Android `.apk` file without requiring Expo Go or Google Play Developer accounts.

### Prerequisites on Build Machine
- OpenJDK 17 (`JAVA_HOME` set to JDK 17).
- Android SDK (API 34/35/36 with `build-tools`).

### Building the Release APK locally

1. Navigate to the Android project folder:
   ```bash
   cd apps/mobile/android
   ```

2. Run the Gradle release assemble command:
   ```bash
   ./gradlew assembleRelease
   ```
   *(On Windows PowerShell, run: `.\gradlew.bat app:assembleRelease`)*

3. Output Location:
   ```
   apps/mobile/android/app/build/outputs/apk/release/app-release.apk
   ```

4. **Distributing to Employees**:
   - Distribute `app-release.apk` directly via WhatsApp, Slack, Google Drive, or your company internal portal.
   - Employees open the `.apk` on their Android phone, enable "Install unknown apps" for the browser/files app, and tap **Install**.
   - The app runs in full standalone native mode with native Biometrics (Fingerprint/FaceID), GPS geofencing, and selfie camera verification.

---

## 6. Real-World Operations & Day-to-Day HR Features

1. **Bank Salary Payout Export (NEFT / RTGS / Excel)**:
   - Navigate to **Payroll** > View Completed Run.
   - Click **Export Bank Payout File**. Choose from **HDFC CMS**, **ICICI Bulk Upload**, **SBI Corporate NetBanking**, or **Generic NEFT CSV**.
   - Directly upload the CSV to your corporate banking portal to disburse employee salaries in one click.

2. **Reception / Front-Desk Kiosk Attendance**:
   - Open Upasthiq on a communal tablet or iPad placed at the office reception or security gate.
   - Select **Front-Desk Kiosk** from the navigation.
   - Employees type their numeric **Employee ID** or scan badge, tap **Punch**, and the device captures a live photo verification timestamped with office geofencing.

3. **Automated Background Schedulers**:
   - Automatic midnight punch-out: Closes unattended punch sessions and prompts for regularization.
   - Automatic 1st-of-month leave balance credit: Accrues 1.5 casual leaves to all active employees.

---

## 7. Health Checks & Verification

- **API Liveness**: `GET /v1/health/live` returns `{"status":"ok","uptime":...}`
- **API Readiness**: `GET /v1/health/ready` returns `{"status":"ready","database":"connected"}`
- **Monorepo Tests**:
  ```bash
  npm test --workspaces
  ```
- **Monorepo Typecheck**:
  ```bash
  npm run typecheck
  ```
