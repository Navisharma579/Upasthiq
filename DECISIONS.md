# UPASTHIQ Architectural Decision Records (ADR) & Governance Log

**Project**: UPASTHIQ — Intelligent Attendance & HR Management  
**Version**: 2.0  
**Date**: 27 September 2026  
**Status**: Living Architecture Governance Log  

---

## Index of Decisions

- [ADR-001: Monorepo Architecture & Package Management](#adr-001-monorepo-architecture--package-management)
- [ADR-002: Backend Framework & API Protocol](#adr-002-backend-framework--api-protocol)
- [ADR-003: Frontend Web Architecture](#adr-003-frontend-web-architecture)
- [ADR-004: Mobile Platform Architecture](#adr-004-mobile-platform-architecture)
- [ADR-005: Multi-Tenant Isolation Strategy](#adr-005-multi-tenant-isolation-strategy)
- [ADR-006: Dual Storage Adapter (Development vs Production)](#adr-006-dual-storage-adapter-development-vs-production)
- [ADR-007: Identity, Sessions, and CSRF Protection](#adr-007-identity-sessions-and-csrf-protection)
- [ADR-008: Attendance Event Architecture & Immutability](#adr-008-attendance-event-architecture--immutability)
- [ADR-009: Geolocation & Privacy Architecture](#adr-009-geolocation--privacy-architecture)
- [ADR-010: Statutory Payroll & Calculation Boundary](#adr-010-statutory-payroll--calculation-boundary)

---

### ADR-001: Monorepo Architecture & Package Management
* **Status**: Accepted
* **Context**: Need to coordinate Web, Mobile, API, shared wire types, validation schemas, and infrastructure within a single repository while ensuring independent deployability.
* **Decision**: Use npm workspaces with Node.js >= 22 (tested with Node v24). Monorepo structure:
  - `apps/api`: Node.js/TypeScript backend service.
  - `apps/web`: React/Vite/TypeScript web application.
  - `apps/mobile`: React Native/Expo mobile application.
  - `packages/contracts`: Shared TypeScript wire types, DTOs, and interfaces.
  - `infrastructure/`: Docker, deployment manifests, monitoring.
  - `docs/`: Architecture specifications, requirements traceability, and manuals.
  - `tests/`: End-to-end and integration suites.
* **Consequences**: Shared contracts prevent drift between client and server. Reversible tooling; dependencies managed in root `package-lock.json`.

---

### ADR-002: Backend Framework & API Protocol
* **Status**: Accepted
* **Context**: Need high-throughput, low-latency API capable of meeting p95 < 2s for attendance punch requests with schema-enforced validation and low overhead.
* **Decision**: Fastify with TypeScript, Zod schema validation, `@fastify/cookie`, `@fastify/cors`, and `@fastify/rate-limit`.
* **Rationale**: Fastify provides superior I/O throughput and lower memory footprint compared to Express, with built-in schema serialization and strict request lifecycle hooks (`onRequest`, `onError`, `onClose`).

---

### ADR-003: Frontend Web Architecture
* **Status**: Accepted
* **Context**: HR administrators, managers, and employees require responsive, accessible, high-performance web interfaces without heavy bundle overhead.
* **Decision**: React 19 + TypeScript + Vite. Accessible design system with custom CSS variables (no bloated third-party CSS runtime). Lucide icons for accessible iconography.
* **Rationale**: Fast build times (Vite build < 3.5s), zero CSS runtime overhead, WCAG 2.2 AA compliant contrast and focus rings, mobile responsive without horizontal overflow.

---

### ADR-004: Mobile Platform Architecture
* **Status**: Accepted
* **Context**: Attendance requires native device access (GPS, camera/biometrics, SecureStore) on Android (first priority) and iOS, with offline sync capabilities.
* **Decision**: React Native with Expo SDK 54 workflow.
* **Evaluation (Expo vs Bare React Native)**:
  - Bare React Native requires platform-specific Xcode tooling on local machines; developer host is Windows where native macOS/Xcode is unavailable.
  - Expo manages native bridges cleanly (`expo-location`, `expo-secure-store`), supports local development runs via Android Emulator/web preview, and enables cloud EAS builds for iOS production binaries without requiring local macOS hardware.

---

### ADR-005: Multi-Tenant Isolation Strategy
* **Status**: Accepted
* **Context**: SaaS platform serving multiple distinct client companies. Strict compliance and privacy requirement: Company A must never observe, mutate, or infer Company B's data.
* **Decision**: Shared-database, tenant-isolated logical partitioning.
  - Every tenant entity possesses an immutable `companyId` indexed property.
  - Tenant identity is derived *solely* from the verified server-side session token / cookie, never from untrusted client-supplied headers or query parameters.
  - All read and write operations apply server-side `companyId` filters.
  - Cross-tenant security test suite verifies isolation on every test run.

---

### ADR-006: Dual Storage Adapter (Development vs Production)
* **Status**: Accepted
* **Context**: Fast, deterministic local development without requiring local Docker/cloud credentials, while enforcing strict production database readiness.
* **Decision**:
  - Development: File/in-memory transactional JSON adapter with deep cloning (`structuredClone`), file locking (`.lock`), atomic file sync (`.tmp` -> replace), and pre-seeded synthetic data.
  - Safeguard: The API explicitly crashes (`Production startup refused`) if started in `production` mode with the development adapter.
  - Production target: MongoDB Atlas with Mongoose schema validation and multi-document transactions.

---

### ADR-007: Identity, Sessions, and CSRF Protection
* **Status**: Accepted
* **Context**: Sensitive employee records and attendance require defense against session hijacking, XSS token extraction, and CSRF.
* **Decision**:
  - Web: Session token stored in `HttpOnly`, `SameSite=Lax`, `Secure` cookie (no tokens in `localStorage`). State-mutating requests (`POST`, `PATCH`, `DELETE`) require a matching `X-CSRF-Token` header.
  - Mobile: Bearer token stored in hardware-backed `SecureStore` (Keychain on iOS, Keystore on Android).
  - Passwords: Salted scrypt hashing with constant-time verification (`timingSafeEqual`).
  - MFA: Time-based One-Time Password (TOTP, RFC 6238) with AES-256-GCM encrypted secrets at rest. Privileged roles (`owner`, `hr`) enforce MFA.

---

### ADR-008: Attendance Event Architecture & Immutability
* **Status**: Accepted
* **Context**: Attendance data forms the legal basis for wage calculation and dispute resolution. Clock tampering or retroactive manipulation must be impossible.
* **Decision**:
  - Punch events (`punchEvents`) are strictly append-only and immutable.
  - Server timestamp is the authoritative time record; client timestamp is preserved for clock skew detection and offline replay inspection.
  - Derived attendance states (`attendanceDaily`) are generated asynchronously from raw events, shifts, and versioned policies.
  - Regularizations append correction records; they never overwrite raw punch logs.

---

### ADR-009: Geolocation & Privacy Architecture
* **Status**: Accepted
* **Context**: Employee privacy rights (India DPDP Act and global data protection standards) prohibit continuous background tracking.
* **Decision**:
  - Ephemeral foreground GPS collection at punch events only.
  - Transparent user education dialog before requesting location permissions.
  - Server-side geofence calculation (Haversine formula against configured office coordinates); client "inside/outside" claims are untrusted.
  - Location accuracy threshold enforced; fallback to exception/regularization workflow if GPS is degraded indoors, never automatic disciplinary action.

---

### ADR-010: Statutory Payroll & Calculation Boundary
* **Status**: Accepted
* **Context**: Payroll involves legal obligations (Provident Fund, ESI, Professional Tax, TDS).
* **Decision**:
  - Core HRMS calculates payable days, approved overtime, and loss-of-pay (LOP) days.
  - Statutory calculation formulas are company-configurable and must be backed by documented accounting review before live payroll execution.
  - Historical closed payroll periods are permanently locked; corrections require retroactive adjustment entries in subsequent periods.
