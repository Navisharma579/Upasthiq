# Initial implementation contract

The user authorized starting implementation on 27 September 2026. This begins the approved proposed architecture; it is not a claim all business or production decisions are settled. This first increment is a runnable web/mobile foundation for tenant setup, identity, employee master, invitation activation, dashboard and audit. Unimplemented Phase 1 features remain tracked separately.

Shared types are in packages/contracts/src/index.ts. API base /v1 on port 4000. Web Vite port 5173 proxies /v1 to API. JSON envelope for errors follows ApiErrorBody. Lists return {items,total}; single Employee endpoints return {employee}. Auth returns Session. Local development can use a clearly marked persistent synthetic JSON store; production must refuse this adapter. MongoDB integration remains required before real data. Use npm workspaces initially because npm is available; no package manager has been installed globally.

Endpoints:
- POST /auth/login {email,password,companyId?,client:'web'|'mobile'} -> Session. Web HttpOnly cookie plus CSRF header X-CSRF-Token on writes, mobile bearer token with OS secure storage. No auth tokens in localStorage.
- POST /auth/signup {companyName,name,email,password,client} -> Session.
- GET /auth/me -> Session; POST /auth/logout and /auth/logout-all -> {ok:true}.
- POST /auth/mfa/enroll -> {secret,uri}; POST /auth/mfa/verify {code} -> Session; enrollment and challenge use current session. mfaRequired means only auth/me, MFA and logout endpoints are allowed.
- GET /dashboard -> Dashboard.
- GET /employees?search=&department=&status=&page=1 -> {items:Employee[],total:number}; GET /employees/:id -> {employee}; POST /employees EmployeeInput -> {employee}; PATCH /employees/:id EmployeeInput+{version} -> {employee}.
- GET /me/profile -> {employee:Employee|null}; PATCH /me/profile {phone,version} -> {employee}; self may only change phone in this increment.
- GET /audit-events -> {items:AuditEvent[],total}.
- GET /invitations -> {items:Invitation[],total}; POST /invitations {employeeId} -> {invitation}; POST /invitations/accept {token,name,password,client} -> Session.
- GET /company -> {company}; PATCH /company {name,timezone} -> {company}.
- GET /health/live -> {status:'ok',mode:'development'|'production'}.

Owner/HR employee create/edit/invite; owner company update; manager department scope based on own employee; employee self only; auditor audit read. No salary data in initial employee DTO. Dashboard follows same scope. CSRF tokens returned by me/auth and checked on cookie writes. Login response token only for explicit mobile client. Local-only demo credentials documented and seed gated by environment. Attendance/leave/payroll shown only as unavailable roadmap features, no invented records or functional punch controls. All initial seed data visibly synthetic.
