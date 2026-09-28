# Implementation decisions and holds

The user's instruction to start building authorizes the first implementation increment. It does not resolve all business decisions in the Phase 0 register or authorize production deployment.

| Decision | Current implementation choice | Remaining hold |
|---|---|---|
| Product/repository | Upasthiq in E:\Upasthiq; preserve all Phase 0 artifacts | Commercial name and source sign-off remain separate |
| Architecture | TypeScript API, React web, React Native mobile; shared wire types | No production infrastructure provisioned |
| Tooling | npm workspaces, Node 22 or newer, lockfile; Vite web and Expo 54 mobile | npm replaces proposed pnpm as reversible tooling choice |
| Mobile | Expo development workflow, Android-first; SDK-compatible React/React Native versions | Device/OS support matrix and store distribution not accepted yet |
| Identity | Email/password with scrypt; HttpOnly cookie+CSRF on web, bearer token in native SecureStore; privileged TOTP enrollment | Phone/OTP, reset delivery, recovery design and independent security review remain |
| Authorization | Owner/HR manage employee master; manager department scope; employee self; auditor audit scope | Full configurable role/field permission model remains |
| Development storage | Persistent local JSON with serialized atomic mutations and tenant checks, synthetic data only | MongoDB Atlas transaction/index validation required before real data; application refuses production JSON adapter |
| Providers | No paid providers, cloud accounts, mail/SMS or object store created | Region, residency, secrets/KMS, mail, storage and scanner selection remain |
| Privacy | No GPS, selfie or document collection in this increment | Real employee data, notices, retention/legal basis and access/deletion workflow approval remain |
| Product scope | Runnable identity + employee-management increment on web/mobile; real server data | Attendance, leave and payroll remain later phases, not simulated as functioning features |

The local adapter is for a single development API process. It is not a substitute for production database isolation, transaction or durability verification. Stop the API before copying/restoring its local file. Do not enter actual employee personal or payroll data.

Each later change must inspect current code, use the requirements matrix, identify dependencies, validate inputs and authorization, add relevant tests, run quality checks and report real results. Irreversible migrations and deletion of working functionality require approval. This increment makes no production compliance or entire-Phase-1 completion claim.
