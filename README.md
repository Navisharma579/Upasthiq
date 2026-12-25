# Upasthiq

Upasthiq is a multi-tenant HRMS and attendance platform for managing employees, shifts, attendance, leave, payroll, recruitment, assets, and workplace operations.

## Highlights

- Employee, organization, role, and tenant management
- GPS and geofenced attendance with selfie verification
- Shift scheduling, regularization, leave, and approvals
- Payroll calculation, tax configuration, payslips, and payout exports
- Recruitment, assets, announcements, and helpdesk workflows
- React web application and React Native mobile application
- Fastify REST API with JWT authentication, MFA, and RBAC

## Architecture

```text
apps/
  api/       Fastify REST API
  web/       React 19 and Vite web application
  mobile/    React Native and Expo mobile application
packages/
  contracts/ Shared TypeScript types and models
infrastructure/
  docker/    Docker and container deployment configuration
docs/        Product and architecture documentation
tests/       End-to-end and integration tests
```

## Prerequisites

- Node.js 22.14 or later
- npm
- MongoDB, or the repository's local JSON fallback
- Docker and Docker Compose for containerized deployment
- Android Studio/JDK 17 for native Android builds

## Local Setup

```bash
git clone https://github.com/Navisharma579/Upasthiq.git
cd Upasthiq
npm install
cp .env.example .env
```

Update `.env` with the required database and application settings, then start the API and web app:

```bash
npm run dev
```

To start the mobile application:

```bash
npm run dev:mobile
```

## Available Commands

```bash
npm run dev          # Start the API and web development servers
npm run dev:mobile   # Start the Expo mobile application
npm run build        # Build the web application
npm run typecheck    # Type-check all workspaces
npm test             # Run workspace tests
npm run test:e2e     # Run Playwright end-to-end tests
npm run lint         # Lint application and package source
npm run build:apk    # Build a standalone Android APK
```

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for Docker, Vercel, MongoDB, environment, and Android APK deployment instructions.

Additional project documentation:

- [Development Progress](DEVELOPMENT_PROGRESS.md)
- [Architecture and Technical Decisions](DECISIONS.md)

## License

License information has not been specified for this repository.
