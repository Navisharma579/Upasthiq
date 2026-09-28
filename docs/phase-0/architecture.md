# Upasthiq proposed architecture

All designs in this file are proposals pending approval. Source requirements remain traceable through the matrix. Logical schemas are sufficiently detailed for contract review; executable validators, migration scripts and OpenAPI are Phase 1 or feature implementation outputs.

## System boundaries and dependencies

```mermaid
flowchart LR
  W[React web portal] --> A[Node TypeScript API]
  M[React Native employee and manager app] --> A
  A --> I[Identity and tenant authorization]
  A --> D[Domain modules]
  D --> DB[(MongoDB Atlas)]
  D --> F[Private object storage]
  DB --> O[Transactional outbox worker]
  O --> N[Email push and in app delivery]
  O --> R[Reports payroll documents and scanning]
  A --> T[Redacted telemetry]
  O --> T
```

Choose a modular monolith initially because shared authorization, transactions and attendance/payroll consistency dominate early requirements. API and worker deploy separately from one codebase; no microservice or event-broker requirement is implied. A durable outbox in MongoDB avoids an initial Redis dependency. A worker lease, retry schedule and dead-letter state support delivery recovery. Delivery is at least once; consumers deduplicate.

Proposed repository layout: apps/web, apps/mobile, apps/api, apps/worker; packages/contracts, packages/domain, packages/authz, packages/config, packages/test-fixtures; infra; docs. UI clients depend on shared wire contracts, not database models. Domain modules own their writes; reporting uses authorized projections. Payroll consumes approved frozen attendance/leave snapshots rather than mutable live totals.

Proposed dependencies to evaluate and pin during Phase 1: TypeScript, React, React Native, Node LTS, Fastify for API transport, MongoDB official driver, JSON Schema/OpenAPI tooling, a shared validation library, test runner, web browser test runner, Android E2E runner, structured logging and OpenTelemetry. Package manager proposal: pnpm workspaces. Framework versions, licenses, native build compatibility and support windows must be checked before installation; none have been selected or installed here. Mobile native toolchain choice remains D05. Maps, mail, push, scanning, KMS, secret manager and cloud hosting require provider decisions; avoid binding domain logic to a vendor SDK.

Trust boundaries: public clients → API authentication → tenant/object/field authorization → domain validation → tenant repositories → private storage. A worker carries validated tenant and job context and cannot use arbitrary companyId supplied by a client. Platform administration is separate from company administration; cross-company support access is exceptional, time-bound and audited.

## Web and mobile screen inventory

W means web route/view, M means mobile screen; identical identifiers indicate a shared journey, not necessarily identical UI. Roles: SA platform super admin, CO company owner, HR HR admin, PS payroll specialist, LM line manager, E employee, AU auditor. Menu visibility is not authorization. Every view includes normal, loading, empty, validation error, permission denied, server error, success and offline/unavailable treatment; destructive actions require explicit confirmation. Mobile pending actions must never look server-confirmed. Labels, focus order, keyboard interaction, contrast, screen-reader semantics and responsive layouts target WCAG 2.2 AA.

| ID | Views and key actions | Web audience | Mobile audience | Delivery |
|---|---|---|---|---|
| S01 | Welcome, company signup, invitation verification, activation | CO, HR, E | E invitation/activation | P1 |
| S02 | Login, reset, MFA challenge/enrollment/recovery | All | E, LM | P1 |
| S03 | Privacy notice, consent history, permission education | All | E, LM foreground location/camera explanation | P1 baseline; P2 device permissions |
| S04 | Security settings, sessions, logout all, login history, alerts | All self; HR scoped oversight | E, LM self | P1 |
| S05 | Tenant setup, organization, branches, departments, cost centers, designations | CO, HR | None | P1 |
| S06 | Employees list, create/detail/edit, manager hierarchy, lifecycle, change history | HR, CO; scoped LM; self E | E own profile and contacts | P1 |
| S07 | Import upload, mapping, preview, row errors, commit/result | HR | None | P1 |
| S08 | Documents upload, verification, expiry; custom fields and field visibility | HR; E own documents | E own documents | P1 |
| S09 | Roles, permissions, department scope, memberships, invitation and suspension | CO, authorized HR | None | P1 |
| S10 | Home/status, assigned shift/site, punch eligibility | E self; LM team summary | E, LM | P1 shell; P2 attendance |
| S11 | Punch capture, location/camera retry, confirmation/receipt | E if approved browser punch | E | P2; browser punch D15 |
| S12 | Active session, break start/end, punch-out receipt | E if browser allowed | E | P2 |
| S13 | History/calendar, daily detail, raw receipt and correction trail | E; scoped HR, LM | E | P2 |
| S14 | Offline queue, pending/review/rejected items, retry outcomes | Read status only | E | P2 |
| S15 | Device registration, trusted/revoked devices, device change | HR and self management | E registration/replacement | P2 |
| S16 | Offices map, geofences, accuracy/radius settings | HR | E assigned office context | P2 |
| S17 | Attendance policies, effective versions, precedence, preview | HR | E read applicable policy | P2 |
| S18 | Shifts, roster, split/night assignments, swap request/decision | HR, LM; E read/request | E roster/swap; LM approval | P2 core; P3 swaps |
| S19 | Holiday and weekly-off calendar, optional holiday selection | HR; LM/E calendar | E calendar/selection | P3 |
| S20 | Live team board, no-shows, anomalies, exception detail, review close | HR, LM | LM board/review | P2 |
| S21 | Regularization request/detail/evidence; manual punch request | E, HR, LM within scope | E | P2 |
| S22 | Approval inbox/detail/decision, delegation; workflow builder on web | HR, LM, CO by authority | LM decisions, E request status | P2 base; P3 generalized |
| S23 | Attendance cutoff, lock, reopen request and impact | HR, PS, designated approver | None | P2 lock; P4 payroll linkage |
| S24 | Leave balances, ledger, application, cancellation, attachments | E; HR/LM scope | E; LM approvals | P3 |
| S25 | Leave policy/accrual/carry forward/sandwich, adjustment and team calendar | HR; LM calendar | E/LM calendar | P3 |
| S26 | Salary templates/components, revisions, statutory configuration | PS, specifically permitted HR | None | P4 |
| S27 | Payroll run, reconciliation, preview, exceptions, maker-checker, lock, final settlement | PS, checker, AU read | None | P4 |
| S28 | Payslip list/detail/download | E self; authorized PS | E self | P4 |
| S29 | Onboarding/exit checklists, assets assignment/recovery | HR, E own tasks | E own tasks/assets | P3 |
| S30 | Helpdesk requests/detail, announcements and acknowledgements | HR, LM, E | E, LM | P3 |
| S31 | Reports, CSV/XLSX exports, schedule, job/download status | HR, LM, PS, AU scoped | LM summaries; E self where permitted | P3/P4 |
| S32 | Notifications inbox/detail/preferences | All | E, LM | P1 security mail; P3 full |
| S33 | Audit search/detail, retention settings, privacy access/correction requests | CO, HR, AU scoped | E privacy request | P1 audit; P3 full privacy workflow |
| S34 | Integrations settings, delivery health and retry | CO, designated admin | None | P3 |
| S35 | Platform tenant administration, suspension, subscription/billing | SA; CO own billing | None | P1 tenant admin minimum; commercial P3 |
| S36 | Settings, language/timezone formatting, help and support | All | E, LM | P1 baseline |

Optional kiosk/QR/selfie UX extends S11/S15 after D15: kiosk enrollment/session, rotating QR challenge, selfie capture/retry, verification result and manual fallback. No biometric face recognition is inferred. SA requires a separate web administration surface; AU receives read-only authorized reports, never blanket unmasked personal data.

## Attendance state machine

Separate event ingestion, work session, review and accounting lock state. A single status field cannot safely express all four. Session duration uses accepted effective event times and UTC instants; the work date is the scheduled shift anchor date in the site's IANA timezone. Online events use server time; offline claimed time remains evidence until validated or approved. Ingest time is always retained.

```mermaid
stateDiagram-v2
  [*] --> NoOpenSession
  NoOpenSession --> Working: accepted punch in
  Working --> OnBreak: accepted break start
  OnBreak --> Working: accepted break end
  Working --> Closed: accepted punch out
  Working --> NeedsClosure: missing punch deadline
  OnBreak --> NeedsClosure: missing punch deadline
  NeedsClosure --> Closed: approved correction or authorized policy auto close
  Closed --> NoOpenSession: eligible next session or split segment
```

| Current state | Command | Guards and atomic effects | Failure/result |
|---|---|---|---|
| No open session | Punch in | Active employee and membership, valid session, eligible shift/policy, device rule, geofence evidence; create immutable event and session, claim idempotency key, append audit/outbox in transaction | 401/403 authentication/authorization; 409 open conflict; 422 policy failure or explicit review |
| Working | Start break | Valid session, no open break; append break event, snapshot paid/unpaid rule, CAS session version | 409 overlap/stale version; 422 invalid type |
| On break | End break | Matching open break, nonnegative accepted time; append event, update projection | 409 absent break or stale version |
| Working | Punch out | Match open session/shift, validate required location, append event, close session, derive gross and net duration | 409 no session; 422 invalid chronology/evidence |
| On break | Punch out | Proposed default: return OPEN_BREAK conflict with end-break action; automatic break termination only if approved policy says so | D12 must decide; no silent invented end |
| Working/on break | Deadline worker | Recheck current state under version/lease; create exception; policy-authorized auto-close appends synthetic adjustment with reason and provenance | Never manufacture employee punch; flag provisional summary |
| Any | Duplicate key and identical payload | Return original stored outcome/receipt; no repeat side effects | Same key with different payload → 409 IDEMPOTENCY_MISMATCH |
| Closed | Correction approval | Authority and cutoff check; append adjustment, preserve original events, recalculate versioned summary | Locked period → explicit reopen workflow required |
| Any | Suspended employee/revoked device | Deny new actions according to current security state; route unclosed session to HR exception | Do not silently close or accept queued events |

Ingestion states: LOCAL_PENDING → RECEIVED → ACCEPTED, REVIEW_REQUIRED or REJECTED. Timeout/response loss keeps an uncertain client outcome and retries the same UUID; it is not proof of failure. Review approval creates an accepted adjustment/reference once; rejection preserves outcome and reason. An offline sequence uses device key ID, sequence number, previous-event digest, UUID, capturedAt, location capturedAt, payload digest and signature; encryption keys live in OS secure storage. These controls detect some tampering but cannot prove physical presence on a compromised device. Reinstall, sequence gaps, changed payload, replay, clock drift, stale fixes, impossible travel and conflicting online activity require explicit review policy.

Review states: OPEN → APPROVED or REJECTED; approvals are append-only decisions with actor, reason and workflow snapshot. Resubmission creates a new linked request. Period states: OPEN → FROZEN → PAYROLL_LOCKED; reopen request → independently authorized reopening → new reconciliation/payroll version. No correction or new policy silently rewrites a closed payroll period.

Daily derived classification is distinct from session state: pending, present, half-day, absent, leave, holiday, weekly off, and exceptions/late/early/overtime flags. Thresholds, payable-day rounding, policy precedence, overlap rules and overtime require D09–D14. Proposed precedence is employee assignment, then site, then company, with one resolved version snapshotted per session; this is not yet approved.

Calculation invariants: no negative intervals; no overlapping accepted employee sessions or breaks; net = gross minus applicable unpaid break intervals; paid break and overtime treatment are versioned; multiple split segments aggregate once; schedule changes cannot move historical events silently. Missing punches produce provisional totals. Approved leave/holiday/week-off treatment reconciles via a dated policy snapshot. DST ambiguity/nonexistent local times require explicit offset/selection rather than locale parsing.

## Logical database schemas and relationships

Use MongoDB collections, with JSON Schema validators and application validators. C below means common tenant envelope: _id ObjectId, companyId ObjectId, createdAt/updatedAt UTC dates, createdBy/updatedBy actor IDs and version integer. Tenant is the root; platform principals and global permission catalog are explicit exceptions. All references between tenant-owned records validate matching companyId. MongoDB does not provide foreign-key enforcement: enforce it in services/transactions and test orphan and cross-tenant writes. Immutable collections keep updatedAt/updatedBy fixed to creation values and never increment in place.

Money uses Decimal128 or integer minor units with explicit currency; never binary floating point. Durations are integer milliseconds or seconds under one agreed contract. Local attendance dates are YYYY-MM-DD plus IANA timezone and shift reference. Closed snapshots retain resolved policy and relevant input versions. Sensitive fields use envelope encryption with keys outside the database. Soft deletion preserves unique employee-code history by default; retention deletion is a separate authorized workflow.

| Collection | Fields beyond C and principal relationships | Constraints/indexes |
|---|---|---|
| tenants | name, slug, status, defaultTimezone, currency, settingsVersion | Root _id referenced as companyId; unique slug; provision transaction |
| users | login identifiers, verified flags, passwordHash or identity provider subject, status | Proposed global identity; normalized verified identifier uniqueness; no company-scoped business data here |
| memberships | userId → users, employeeId?, status, roleIds, departmentScopeIds | C; unique companyId+userId; employee mapping unique when present |
| roles / permissions | name, permissionKeys, fieldMasks, systemRole; catalog key/description | Tenant roles unique companyId+name; immutable global permission catalog; prevent escalation |
| authSessions / mfaCredentials | userId, tokenHash, familyId, expiresAt, revokedAt; encrypted MFA secret, hashed recovery codes | Global identity records; tenant binding validated each request; TTL only approved expired session artifacts |
| invitations / authChallenges | tenant, intended identity/role, tokenHash, expiresAt, consumedAt; challenge attempt count | Single-use atomic consumption; no plaintext tokens; delivery via outbox |
| privacyNotices / consentRecords | notice version/purpose/body hash/effective date; userId, action, recordedAt, noticeVersion | Append acceptance/withdrawal; no assumption consent is sole legal basis |
| employees | employeeCode, userId?, lifecycleStatus, personal profile, employment type, joinedOn, probationUntil, managerId, departmentId, designationId, officeId, costCenterId, contacts, nominee, customValues | Unique companyId+employeeCode; manager must be same company; hierarchy cycles rejected; sensitive subfields encrypted/masked |
| departments / designations / costCenters | code, name, parentId? | Unique companyId+code; hierarchy cycle validation |
| offices / geofences | office name/address/timezone; officeId, geometry center/polygon, radiusMeters, accuracyLimit, effective range | Index companyId+officeId; optional 2dsphere after query design; numeric coordinate/radius bounds |
| customFieldDefinitions | key, type, validation, allowed readers/writers, effective range | Unique companyId+key+version; validate customValues against definition |
| employmentAssignments | employeeId, manager/department/office/costCenter refs, validFrom, validTo | Effective ranges cannot overlap for same assignment kind |
| fileMetadata | owner entity/type/id, objectKey, mime, size, checksum, purpose, scanState, verificationState, expiresOn, retentionClass | Unique companyId+objectKey; quarantined until scan passes; no public ACL |
| importJobs / importRows | uploader, mapping, fileId, previewHash, state, errors; jobId,rowNumber, normalized fields | Unique companyId+jobId+rowNumber; commit same preview/version once |
| devices | employeeId, installationId, publicKey, keyVersion, status, lastSeenAt, revokedAt | Unique companyId+installationId; device binding rules D15 |
| policies / policyVersions | policy kind/name/scope; policyId, rules, validFrom/To, approvalId, schemaVersion | Unique companyId+policyId+version; immutable published versions; reject overlapping effective ranges within scope |
| shifts / shiftAssignments | shift name/local start/end/day offset/break definitions; employeeId, shiftId, localDate, segment, timezone, resolved UTC window | Unique companyId+employeeId+localDate+segment; overlap/rest validation transaction |
| holidays / shiftSwapRequests | office/calendar, date, optional, name; requester, original/target assignments, workflowId, status | Unique calendar+date+holiday kind within tenant; swaps apply atomically after approval |
| punchEvents | employeeId, sessionId, type, source, serverAt, clientAt, effectiveAt, location snapshot, policyVersionId, deviceId, verification, requestId, idempotencyKey | Append-only; companyId+employeeId+serverAt; unique companyId+idempotencyKey; immutable raw evidence |
| attendanceSessions | employeeId, shiftAssignmentId, anchorDate, timezone, state, openedAt, closedAt?, policyVersionId, activeBreakId?, revision | Partial unique companyId+employeeId while isOpen=true; CAS version for transitions |
| breakEvents | employeeId, sessionId, breakId, START/END, acceptedAt, paid classification, policyVersionId, punchEventId? | Append-only; one effective start/end per break through command service |
| eventIngestions / attendanceExceptions | UUID, device sequence/digest, receivedAt, outcome, receipt; event/session refs, reason, review state | Unique companyId+UUID; payload hash; received evidence distinct from accepted punch |
| dailySummaries | employeeId, anchorDate, revision, current flag, sessionIds, policy versions, gross/unpaid/net, flags, classification, reconciliationVersion | Unique companyId+employeeId+anchorDate+revision; one current revision; companyId+anchorDate lookup |
| correctionRequests / attendanceAdjustments | employeeId, target refs/date, reason, evidence, proposed change, workflowId/status; approved delta, original refs, approver | Adjustments append-only; duplicate pending request rules; never update punchEvents |
| attendancePeriods / reopenRequests | start/end, status, frozenVersion, cutoff, payrollRunId; reason, impact, designated approver | Nonoverlap for same population; CAS lock; reopening audited |
| approvalWorkflows / approvalInstances / approvalDecisions | rules and effective version; subject/type, steps, assigned approvers, status; actor, step, action, reason | Unique terminal decision per step/version; prohibit unauthorized/self decisions per policy |
| leaveTypes / leaveRequests / leaveLedger | type/rules version; employee, interval, units, attachments, workflow; employee, type, delta, reason, requestId, accrualPeriod | Ledger append-only; unique companyId+employeeId+source operation; transaction prevents overspend; half-day unit decimal |
| payComponents / salaryTemplates / salaryRevisions | component formula/type; template refs; employee, effective range, amounts,currency,approval | Salary range nonoverlap; encrypted amounts; precise decimal validation |
| payrollRuns / payrollItems | period, state, maker/checker, inputSnapshotId, formula versions, totals; employee, earning/deduction breakdown, payable units | Unique companyId+period+runVersion; one approved current version; maker != checker |
| payrollInputSnapshots / payslips | immutable employee totals, source summary/leave/policy versions; runId,employeeId,fileId,version | Unique companyId+runId+employeeId+version; locked data immutable |
| checklistTemplates / employeeChecklists / assets / assetAssignments | versioned tasks; employee/task status; asset code/status; employee, issuedAt, returnedAt | Unique companyId+assetCode; one active assignment per asset |
| helpdeskRequests / announcements / acknowledgements | owner/category/status/messages; body/audience/publishAt; announcementId,employeeId,seenAt | Scope message attachments; unique acknowledgment per employee+announcement |
| notifications / deliveryAttempts | recipient, channel, template key, redacted payload, status; provider ref,attempt,retryAt | Unique companyId+recipient+dedupeKey+channel; no sensitive push payload |
| reportJobs / integrationConfigs / subscriptions | report/filter/scope snapshot,fileId,state; encrypted provider config; tenant plan/provider refs/status | Reauthorize at execution and download; secrets outside logs; billing execution scope D21 |
| privacyRequests / retentionPolicies / deletionJobs | subject, type, status, verified identity; data class/duration/legal hold; scoped authorized actions/results | Delete only approved classes; record tombstone/audit; backup expiry strategy |
| auditEvents | actor, action, target type/id, tenant, time, requestId, reason, redacted diff, integrity digest | Append-only DB role; companyId+time; restricted export/archive; never TTL by default |
| idempotencyKeys | key, actor, operation, payloadHash, state, response reference, expiresAt? | Unique companyId+key; retention must cover retries/offline horizon; permanent event uniqueness remains |
| outboxJobs | eventType, aggregateId, payload refs, state,attempts,availableAt,leaseUntil,dedupeKey | Transaction with domain write; companyId+dedupeKey unique; lease/recovery index |

Additional workflow records needed by the endpoint inventory: reportSchedules (report definition, authorized owner, timezone, schedule, nextRunAt, enabled), optionalHolidaySelections (employeeId, holidayId, approvalInstanceId, status; unique tenant+employee+holiday), finalSettlements (employeeId, exitDate, payrollRunId, ruleVersion, state), notificationPreferences (recipientId, channel/purpose choices; unique tenant+recipient), and billingChangeRequests (requested plan, requester, status, effective date). Each uses C and tenant-scoped indexes. Provider webhook receipts record provider event ID, payload digest and processing outcome for replay protection; provider-to-tenant mapping is server-controlled. Attendance work modes such as WFH/field/travel are effective-dated approved assignments, referencing an approval instance and policy version, rather than free-form client flags. Optional kiosk and QR verification will need expiring challenge records if selected; their exact schema is gated by D15.

Required-field baseline for employee creation is proposed as employeeCode, displayName, employmentType, joiningDate and lifecycleStatus, with tenant derived from context. An invitation needs a verified-destination identity under D04. Manager, office, department, custom fields and sensitive personal details become mandatory only according to D08; do not collect nominee or identity documents by default merely because fields exist. Bounds on strings, upload sizes, batch sizes, allowed enums and paging are explicit implementation contracts, to be agreed in P1-01 rather than left as unbounded database fields.

Global identity creates an additional authorization boundary: user profile, recovery and login history endpoints return only self data; a tenant admin can manage memberships but cannot inspect another tenant's membership or revoke a global account without designated authority. If tenant-specific login identities are preferred, decide D03 before schema implementation.

```mermaid
erDiagram
  TENANT ||--o{ MEMBERSHIP : contains
  USER ||--o{ MEMBERSHIP : joins
  TENANT ||--o{ EMPLOYEE : employs
  EMPLOYEE ||--o{ SHIFT_ASSIGNMENT : scheduled
  POLICY_VERSION ||--o{ ATTENDANCE_SESSION : governs
  EMPLOYEE ||--o{ ATTENDANCE_SESSION : works
  ATTENDANCE_SESSION ||--o{ PUNCH_EVENT : records
  ATTENDANCE_SESSION ||--o{ BREAK_EVENT : records
  EMPLOYEE ||--o{ DAILY_SUMMARY : derives
  CORRECTION_REQUEST ||--o{ ATTENDANCE_ADJUSTMENT : authorizes
  APPROVAL_INSTANCE ||--o{ APPROVAL_DECISION : records
  EMPLOYEE ||--o{ LEAVE_LEDGER : accrues
  PAYROLL_RUN ||--o{ PAYROLL_ITEM : includes
  PAYROLL_RUN ||--o{ PAYSLIP : publishes
```

Transactions cover punch+session+idempotency+audit+outbox, approval+adjustment+summary revision, leave decision+ledger, and payroll approval+freeze pointers. External mail/storage operations use outbox and compensation; no external network call inside a DB transaction. File upload cannot become readable until ownership and scan state are committed. Concurrent shift assignment/policy interval validation needs a scope lock/version, since a query-before-insert alone is unsafe.

## API endpoint inventory

Proposed base /v1; all paths below relative to it. Braces denote resource IDs. Each listed verb/path is a proposed operation; implementation produces request/response JSON schemas, examples and authorization tests. No implicit CRUD on financial/event ledgers. For scoped resources, company context is derived from authenticated active membership; a path/header selecting a tenant never grants access.

| Group | Operations | Authorization / main data |
|---|---|---|
| A01 Identity | POST /auth/signup, /auth/login, /auth/refresh, /auth/logout, /auth/logout-all, /auth/password/forgot, /auth/password/reset; POST /auth/mfa/enroll, /auth/mfa/verify, /auth/mfa/recovery-codes/rotate; DELETE /auth/mfa; GET /auth/sessions, /auth/login-history; DELETE /auth/sessions/{id} | Public challenge endpoints throttled; self session endpoints; privileged MFA enforced |
| A02 Tenant and access | GET /me/memberships; POST /auth/select-company; GET/PATCH /company; GET/POST /invitations; POST /invitations/accept, /invitations/{id}/revoke, /invitations/{id}/resend; GET/POST /roles; GET/PATCH /roles/{id}; GET /permissions; GET/PATCH /memberships/{id}; POST /memberships/{id}/suspend | CO/authorized HR; invitation accept token-bound; forbid privilege escalation |
| A03 Employee | GET/POST /employees; GET/PATCH /employees/{id}; POST /employees/{id}/lifecycle-transitions; GET /employees/{id}/history; GET/PATCH /me/profile; GET/POST /departments, /designations, /cost-centers; PATCH /departments/{id}, /designations/{id}, /cost-centers/{id}; GET/POST /employees/{id}/assignments; GET/POST /custom-fields; PATCH /custom-fields/{id} | HR authorized fields; manager scoped read; self allowed fields only; hierarchy validation |
| A04 Files/import | POST /files/upload-intents, /files/{id}/complete; GET /files/{id}; POST /files/{id}/download-url, /files/{id}/verify, /files/{id}/deletion-requests; POST /employee-imports, /employee-imports/{id}/preview, /employee-imports/{id}/commit; GET /employee-imports/{id}, /employee-imports/{id}/errors | Owner/object authorization; quarantine; HR imports; commit preview hash/version |
| A05 Locations/devices | GET/POST /offices; GET/PATCH /offices/{id}; GET/POST /geofences; GET/PATCH /geofences/{id}; POST /devices/register, /devices/{id}/revoke; GET /devices, /me/devices | HR location/device management; employee self registration; effective versions |
| A06 Policies | GET/POST /policies; GET /policies/{id}; GET/POST /policies/{id}/versions; POST /policies/{id}/versions/{version}/publish, /policies/{id}/simulate; GET /me/attendance-policy | HR policy authority; publication immutable/effective-dated |
| A07 Punch | POST /attendance/punch-in, /attendance/punch-out, /attendance/breaks, /attendance/sync; GET /attendance/me, /attendance/sessions/{id}, /attendance/receipts/{id}, /attendance/ingestions/{id}, /attendance/eligibility | Active E self only; idempotent commands; break body action START/END; sync per-event outcomes |
| A08 Review/cutoff | GET /attendance/team, /attendance/exceptions; GET /attendance/exceptions/{id}; POST /attendance/exceptions/{id}/review, /regularizations; GET /regularizations, /regularizations/{id}; POST /regularizations/{id}/cancel; GET/POST /attendance/periods; POST /attendance/periods/{id}/freeze, /attendance/periods/{id}/reopen-requests; POST /attendance/reopen-requests/{id}/decision | Scoped HR/LM; self correction; designated cutoff/reopen authority; audit reasons |
| A09 Shifts/calendars | GET/POST /shifts; PATCH /shifts/{id}; GET/POST /shift-assignments; POST /shift-assignments/bulk-preview, /shift-assignments/bulk-commit; GET/POST /shift-swaps; GET/POST /holidays; PATCH /holidays/{id}; GET /me/roster; POST /optional-holiday-selections | HR/LM roster authority; E own swap/holiday selection; assignment conflicts |
| A10 Approvals | GET/POST /approval-workflows; POST /approval-workflows/{id}/versions; GET /approvals, /approvals/{id}; POST /approvals/{id}/decision, /approvals/{id}/delegations | Assigned approver only; prohibit stale/duplicate decision and unauthorized self approval |
| A11 Leave | GET/POST /leave-types; POST /leave-types/{id}/versions; GET/POST /leave-requests; GET /leave-requests/{id}; POST /leave-requests/{id}/cancellation-requests; GET /leave-balances, /leave-ledger; POST /leave-adjustments, /leave-accrual-runs; GET /leave-calendar | E self, LM scope, HR ledger adjustments; locked period control |
| A12 Payroll | GET/POST /pay-components, /salary-templates; PATCH /salary-templates/{id}; GET/POST /employees/{id}/salary-revisions; GET/POST /payroll/runs; GET /payroll/runs/{id}; POST /payroll/runs/{id}/preview, /payroll/runs/{id}/submit, /payroll/runs/{id}/approve, /payroll/runs/{id}/reject, /payroll/runs/{id}/lock, /payroll/runs/{id}/reopen-requests; GET /payroll/runs/{id}/reconciliation; POST /payroll/runs/{id}/exports, /final-settlements; GET /payslips, /payslips/{id}; POST /payslips/{id}/download-url | PS and independent checker; E own payslips; statutory activation gate |
| A13 HR operations | GET/POST /checklist-templates, /employee-checklists, /assets, /asset-assignments, /helpdesk-requests, /announcements; PATCH /employee-checklists/{id}, /helpdesk-requests/{id}; POST /asset-assignments/{id}/return, /helpdesk-requests/{id}/messages, /announcements/{id}/acknowledge | HR/scoped owner; asset conflicts; audience rules |
| A14 Reports/notifications | GET /reports/attendance, /reports/employees, /reports/payroll; POST /report-jobs; GET /report-jobs/{id}; POST /report-jobs/{id}/download-url; GET/POST /report-schedules; PATCH /report-schedules/{id}; GET /notifications; POST /notifications/{id}/read; GET/PATCH /notification-preferences | Effective role and field scope applied to report and file; notification self only |
| A15 Governance/privacy | GET /audit-events, /audit-events/{id}, /privacy/notices; POST /privacy/acknowledgements, /privacy/requests; GET /privacy/requests/{id}; POST /privacy/requests/{id}/decision; GET/POST /retention-policies; POST /retention-policies/{id}/versions; GET/POST /integrations; PATCH /integrations/{id}; POST /integrations/{id}/test | AU scoped audit, E self privacy; privileged retention/provider configuration |
| A16 Platform/billing | GET/POST /platform/tenants; GET /platform/tenants/{id}; POST /platform/tenants/{id}/suspend, /platform/tenants/{id}/reactivate; GET /billing/subscription; POST /billing/change-requests | SA platform functions; CO own subscription; payment processing not inferred |
| A17 Operations | GET /health/live, /health/ready; private metrics; signed provider callbacks under /webhooks/{provider} if enabled | Public health minimal; internal metrics; webhook signature/replay validation and tenant resolution |

Wire contract: IDs are strings, UTC timestamps ISO 8601, dates and timezones separate, stable enums, pagination by opaque cursor and bounded page size, allowlisted filter/sort fields. PATCH uses expected version/If-Match; stale writes return 409. POST commands with side effects carry an Idempotency-Key; tenant+key uniqueness also binds actor, operation and canonical payload digest. Duplicate same request returns prior outcome, not a new mutation. DTOs forbid companyId/actorId/approvedBy overrides and unknown privileged fields.

Punch request: clientEventId, clientTimestamp, deviceId, shiftAssignmentId if known, location {latitude, longitude, horizontalAccuracyMeters, capturedAt, geofenceId}, optional evidenceFileId, and idempotency header. Server independently resolves employee/policy/site and verifies evidence ownership. Response: receiptId,eventId?,sessionId?,serverTimestamp,status ACCEPTED/REVIEW_REQUIRED/REJECTED,reasonCodes,summaryVersion?; no accepted event ID for a merely pending event. Online accepted command returns 201; replay 200; queued review/asynchronous jobs 202; sync batch returns per-item status and causal failures without hiding partial results.

Error envelope follows PRD: {code,message,details,requestId}. 400 invalid schema; 401 invalid/expired authentication; 403 permission denial; 404 absent or out-of-scope object without existence leak; 409 state/version/idempotency conflict; 422 policy rejection; 429 throttled with retry advice; 503 temporary failure. Details identify safe field errors only. Internal failures use 500 with opaque requestId. Business-denied outcomes are explicit, logged without sensitive evidence, and shown with correction/retry paths.

## Security and privacy architecture

This is an engineering proposal, not a legal compliance opinion. Production requires the privacy/legal reviews already demanded by the sources; no conclusion about current law is asserted here.

| Boundary/risk | Required design and verification |
|---|---|
| Account takeover | Approved password hashing or managed identity, verification, short-lived access session, rotating hashed refresh tokens with reuse detection, privileged MFA, hashed single-use recovery codes, generic reset responses, throttling and security alerts. Browser uses Secure HttpOnly SameSite cookies with CSRF protection; mobile uses OS secure storage. Never web localStorage for bearer secrets. |
| Cross-tenant IDOR | Authenticate, select verified membership, authorize action, apply department/object scope, then field mask. Every repository requires tenant context; aggregate pipelines, joins, bulk imports, export jobs, caches and signed files preserve scope. Test Company A accessing Company B by guessed IDs, filters, cursors, search and counts. |
| Role escalation | Deny by default; explicit grantable permission boundary; HR cannot grant permissions they do not administer. CO cannot become platform SA. Changing membership invalidates cached authorization/session capability. |
| Sensitive personnel/salary | Separate field permissions; encrypted sensitive values; role-specific response DTOs and exports; manager defaults exclude salary, nominee and personal documents. AU sees only approved audit scope. |
| Evidence tampering | Server timestamps and distance calculation; append-only evidence and decisions; offline sequence/signature checks; immutable policy snapshot; human review of uncertainty. Mock GPS signals are not proof of misconduct. |
| Uploads | Private bucket, randomized object keys, short-lived single-object upload authorization, size/type/signature checks, malware quarantine, no execution, authorized download with short expiry, safe attachment disposition. Revalidate object association after upload. |
| Secrets/infrastructure | TLS, database/storage encryption, KMS rotation, secrets manager, least-privilege service accounts, separate environments/accounts, no production data in dev, dependency/license/secret scans. DB and object storage not publicly reachable where provider supports private networking. |
| Privacy | Foreground punch-only GPS by default; no continuous tracking. Explain purpose before OS permission, record notice version, support denied-permission fallback, collect minimum evidence. Selfie optional and separately approved. No face recognition or automated discipline. Retention table approved per data class before real employee pilot. |
| Data subject operations | Verify requester, scope access/correction/export, append correction to immutable employment evidence, evaluate legal hold/retention before deletion; purge primary/object caches and track backup expiry. Audit metadata must avoid retaining erased sensitive content unnecessarily. |
| Logging/analytics | Request IDs, actor IDs under restricted access, reason codes and timings; redact tokens, coordinates, salary, documents and profile payloads. Push/email contains generic prompts to authenticated app, not sensitive records. |
| Availability/recovery | Bounded retries with jitter, timeout/circuit breaker for providers, durable outbox, dead-letter alerts, backups and isolated restore drill, worker crash recovery, migration rollback/recovery plan. RPO/RTO and pilot concurrency are D18. |
| Governance | Separate maker/checker, approved reopening, break-glass support with purpose/time limit, audit review, incident severity and escalation owners; human review for security/payroll/location changes. |

Retention decision register must cover precise GPS, selfie/evidence, attendance events, employee documents, payroll/payslips, audit, auth/login history, notifications, import staging, exports and backups. TTL is appropriate only for approved ephemeral artifacts; it is not a substitute for payroll/audit retention policy. Signed file URLs are bearer grants and cannot be reliably recalled after issue until expiry, so use brief duration and a proxy for particularly sensitive files if required.

Role baseline: E own allowed records and requests; LM assigned department/team attendance and approvals; HR employee administration and attendance/leave policy within grants; PS salary/payroll; CO company configuration and role administration with explicitly granted sensitive permissions; AU read-only selected reports/audit; SA tenant lifecycle and service operations with no default employee data access. Self-approval, delegation and emergency overrides require D07/D14.
