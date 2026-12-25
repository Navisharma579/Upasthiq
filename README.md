<div align="center">

<img src="apps/web/public/logo.png" alt="Upasthiq logo" width="110" />

# Upasthiq

**Attendance, payroll and HR management for Indian businesses, on web and mobile.**

[![Quality checks](https://github.com/Navisharma579/Upasthiq/actions/workflows/ci.yml/badge.svg)](https://github.com/Navisharma579/Upasthiq/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2022.14-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![Expo](https://img.shields.io/badge/Expo-SDK%2054-000020?logo=expo&logoColor=white)

[Live app](https://upasthiq.vercel.app) · [Quick start](#quick-start) · [Deployment](#deployment) · [Documentation](#documentation)

</div>

![Upasthiq admin dashboard](docs/images/1_dashboard.png)

Upasthiq (from *upasthit*, Hindi for "present") brings the everyday work of an HR team into one place: who is at work, who is on leave, and what everyone should be paid. Several companies can use one installation, with each company's data kept separate.

## Features

| Area | What you can do |
| --- | --- |
| **Attendance** | Punch in and out with GPS geofencing, track breaks, view live rosters, and approve regularization requests |
| **Office devices** | Run a front-desk kiosk with photo capture, or connect face and fingerprint machines |
| **Shifts and leave** | Set up fixed, flexible and overnight shifts, leave types, balances, holidays and approvals |
| **Payroll** | Calculate salaries with loss of pay, PF, ESI, professional tax and TDS, then publish payslips and export a bank payout CSV |
| **Tax declarations** | Let employees declare investments and compare the old and new tax regimes |
| **People** | Manage employee records, bulk import, invitations, documents and onboarding checklists |
| **Recruitment** | Post jobs, move candidates through a pipeline, and convert a hire into an employee |
| **Workplace** | Track company assets, post announcements and handle helpdesk tickets |
| **Mobile app** | Give employees attendance, leave, payslips and tax tools, with fingerprint or face unlock |

> [!IMPORTANT]
> Have an accountant review the statutory payroll settings before you use them to pay salaries.

## Screenshots

| Attendance calendar | Payroll | Recruitment |
| :---: | :---: | :---: |
| ![Attendance calendar](docs/images/2_attendance.png) | ![Payroll periods](docs/images/3_payroll.png) | ![Recruitment board](docs/images/4_recruitment.png) |

## Tech stack

| Layer | Technology |
| --- | --- |
| Web | React 19, Vite 7, TypeScript |
| Mobile | React Native 0.81, Expo SDK 54 |
| API | Fastify 5, Zod |
| Database | MongoDB, or a local JSON file for development |
| Integrations | SMTP or Resend for email, Cloudinary for images, n8n for automation |
| Testing | Vitest, Playwright, GitHub Actions |

## Project structure

```text
Upasthiq/
├── api/                     Vercel serverless entry point
├── apps/
│   ├── api/                 Fastify REST API
│   ├── mobile/              Expo mobile app
│   └── web/                 React web app
├── packages/contracts/      TypeScript types shared by all apps
├── tools/biometric-bridge/  Connects face and fingerprint machines
├── infrastructure/docker/   Dockerfiles and Compose setup
├── tests/e2e/               Playwright tests
└── docs/                    Architecture and product documents
```

## Quick start

You need [Node.js](https://nodejs.org) 22.14 or later. Local development does not need a database.

**1. Clone and install**

```bash
git clone https://github.com/Navisharma579/Upasthiq.git
cd Upasthiq
npm install
```

**2. Create a `.env` file in the project root**

```ini
NODE_ENV=development
PORT=4000
HOST=127.0.0.1
WEB_ORIGIN=http://localhost:5173
DATA_FILE=./data/development.json
```

With no MongoDB address set, the API stores its data in `apps/api/data/`, which Git ignores.

**3. Create your first administrator**

Choose your own email and a password of at least 8 characters.

macOS or Linux:

```bash
UPASTHIQ_BOOTSTRAP_EMAIL="you@example.com" \
UPASTHIQ_BOOTSTRAP_PASSWORD="choose-a-password" \
npm run reset:local -w @upasthiq/api -- --confirm-reset
```

Windows PowerShell:

```powershell
$env:UPASTHIQ_BOOTSTRAP_EMAIL="you@example.com"
$env:UPASTHIQ_BOOTSTRAP_PASSWORD="choose-a-password"
npm run reset:local -w @upasthiq/api "--" --confirm-reset
```

> [!WARNING]
> This command replaces everything in the local data file. Run it only for first-time setup or when you want to start again.

**4. Start the app**

```bash
npm run dev
```

Open <http://localhost:5173> and sign in. The API runs at <http://localhost:4000>.

### Mobile app

Set the API address in `apps/mobile/.env`, then start Expo:

```ini
# Android emulator. For a real phone, use your computer's LAN address
# and set HOST=0.0.0.0 in the root .env file.
EXPO_PUBLIC_API_URL=http://10.0.2.2:4000/v1
```

```bash
npm run dev:mobile
```

### Biometric machines

The bridge in [`tools/biometric-bridge`](tools/biometric-bridge/README.md) sends punches from an office machine to Upasthiq. It includes a simulator, so you can try it without hardware. Set the API address in its `config.json` first; the local API uses port 4000.

## Configuration

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` or `MONGO_URI` | MongoDB connection string. Required on Vercel |
| `MFA_ENCRYPTION_KEY` | 64 hexadecimal characters that encrypt authenticator secrets. Keep it unchanged once in use |
| `WEB_ORIGIN` | Web address of the app, with no path |
| `SMTP_*` or `RESEND_API_KEY` | Email delivery for invitations and password resets |
| `CLOUDINARY_*` | Storage for attendance photos |
| `N8N_WEBHOOK_URL` | Optional automation webhook |
| `CRON_SECRET` | Protects the scheduled jobs endpoint. Always set your own value in production |

Generate an encryption key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Never commit real credentials. Keep them in `.env` or in your hosting provider's settings.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API and web app |
| `npm run dev:mobile` | Starts the Expo development server |
| `npm run build` | Builds the web app |
| `npm test` | Runs unit and integration tests |
| `npm run test:e2e` | Runs Playwright browser tests |
| `npm run typecheck` | Checks types in every workspace |
| `npm run lint` | Runs ESLint |
| `npm run build:apk` | Builds the Android APK on Windows (needs JDK 17 and the Android SDK) |

## Roles and security

Every account has one of five roles: **owner**, **HR**, **manager**, **employee** or **auditor**. The API checks the role and company on the server.

- Web sessions use HTTP-only cookies with CSRF protection.
- Passwords are hashed with scrypt.
- Users can turn on authenticator-app verification, with secrets encrypted using AES-256-GCM.
- Sign-in attempts are rate limited, and administrative actions are written to an audit log.

## Deployment

- **Vercel and MongoDB Atlas:** follow the [Vercel guide](docs/vercel-deployment.md).
- **Docker and Android APK:** follow the [deployment guide](DEPLOYMENT.md).

## Documentation

- [Architecture](docs/phase-0/architecture.md)
- [Technical decisions](DECISIONS.md)
- [Development progress](DEVELOPMENT_PROGRESS.md)
- [Biometric bridge setup (Hindi)](tools/biometric-bridge/README.md)

## Contributing

Create a branch, make your change, and check that `npm run lint`, `npm run typecheck` and `npm test` pass before you open a pull request.

## License

No license has been specified, so all rights are reserved by the author.
