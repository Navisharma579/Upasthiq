# Upasthiq delivery and acceptance plan

Status: proposed. Requirements and task definitions below are not implementation authorization. All backlog items are Not started; owners are suggested roles, not assigned people. Effort is relative: S up to roughly 2 engineering days, M 3–5, L 6–10, XL requires decomposition before commitment. These are discovery estimates, exclude waiting for business decisions and cannot establish the 24-week schedule without capacity planning.

## Feature implementation backlog

Each numbered functional requirement has its own B-{PRD ID} child item in the traceability matrix, including a feature-specific outcome and T-{PRD ID} acceptance test. The epics below group those individual items and add dependencies, ownership, effort and delivery phase. Every child requires the shared validation, authorization, isolation, audit and UX acceptance suite. Scope is not complete merely because an epic title is implemented.

| Epic | Features and linked children | Dependencies | Owner | Size | Priority / phase |
|---|---|---|---|---|---|
| E00 Delivery foundation | B-X01–B-X18 cross-cutting controls; repo, contracts, CI, environments, release controls | Architecture approval, D01–D08,D24 as relevant | Tech lead/DevOps/QA | XL | Must / P1 baseline and all phases |
| E01 Identity | B-01-001 through B-01-010: signup, invitations, activation, login/reset, MFA, sessions, permissions, suspension, privacy, alerts | E00, identity and tenancy decisions | Backend/web/mobile/security | XL | Must / P1 |
| E02 Employee master | B-02-001 through B-02-010: lifecycle, profiles, contacts, hierarchy, employment, locations, documents, fields, import, history/self-service | E01, field matrix, storage/scanner | Backend/web/mobile | XL | Must / P1 |
| E03 Attendance foundation | B-03-001–006: policies, punch, GPS, fallback, device and duplicates, receipts | E01–02, E04 minimal shifts, D09–D11,D15 | Backend/mobile/HR | XL | Must / P2 |
| E03b Attendance lifecycle | B-03-007–010: breaks, split/night, missing out | E03, D12, clock/timezone fixtures | Backend/mobile/QA | XL | Must / P2 |
| E03c Attendance rules | B-03-011–014: grace, payable classification, WFH/field/travel, offline | E03b, D09–D13 | Backend/mobile/HR | XL | Must / P2 |
| E03d Evidence and review | B-03-015–017: optional selfie/kiosk/QR, anomaly review, corrections | E03, approval service, D14–D15 | Backend/mobile/security | XL | Core review Must; optional capture scope pending / P2 |
| E03e Cutoff and overtime | B-03-018–020: holiday work, overtime/comp-off, freeze and cutoff | E04 calendars, leave reconciliation, D12,D16 | Backend/HR/payroll | L | Must / P2 baseline, P4 integration |
| E04 Scheduling | B-04-001–007: shifts, roster, swaps, differential, timezone/DST, holidays, rest conflicts | E02, policy/calendar decisions | Backend/web/HR | XL | Minimal assignment P2; full P3 |
| E05 Leave/approvals | B-05-001–007: accrual, sandwich, ledger, applications/cancellation, multilevel approval, overlap, unpaid export | E02,E04, approval workflow, D14,D17 | Backend/web/mobile/HR | XL | Must / P3 |
| E06 Payroll | B-06-001–010: components, salary revision, payable days, LOP/arrears, overtime, preview/checker, slips, reviewed statutory config, final settlement/lock, audit/export | Accepted attendance and leave; D16; specialist-reviewed sample | Backend/PS/QA | XL | Must except statutory activation gated / P4 |
| E07 HR operations | B-07-001–004: checklists, assets, helpdesk, announcements | E02 and files/notifications | Web/mobile/HR | L per feature | Planned / P3 |
| E07b Dashboards | B-07-005–006: live board, employee/manager dashboard | E03; scope filters and exception projection | Web/mobile/backend | L | Must / P2 attendance; P3 full |
| E07c Reporting and delivery | B-07-007–009: scheduled CSV/XLSX, email/push/in-app, audit/retention | Outbox, authorization, D08,D19 | Backend/web/DevOps | XL | P1 security/audit base; P3/P4 full |
| E07d Tenant commercial | B-07-010: tenant administration and subscription | E01, D21 | Web/backend/product | L | P1 basic tenant admin; P3 commercial scope |
| E08 Release/handover | B-X06–X18 as applicable: load, review, restore, UAT, training, handover | All release-scope features accepted, D18–D24 | QA/security/DevOps/product | XL | Must / P5 |

P0 is this discovery package; P1 foundation; P2 attendance; P3 HR/leave/reporting; P4 payroll; P5 hardening/pilot/release. These labels are proposed because the supplied documents do not define numbered Phase 0/1. The source 24-week baseline remains unapproved; P0 outputs do not claim the discovery interviews, UX prototype or signed acceptance have occurred.

## Testing and acceptance criteria

Every T-{PRD ID} case contains the specific outcome in the matrix plus the following common suite. All are planned and not executed.

| Test set | Given–When–Then acceptance |
|---|---|
| T-BASE-01 positive and validation | Given an authorized actor and valid inputs, when the operation succeeds, then stored state and visible receipt match the feature outcome; malformed/missing/boundary inputs produce documented errors without partial mutation. |
| T-BASE-02 identity and roles | Given anonymous, expired, suspended and each applicable role, when invoking the operation directly, then only approved grants succeed, including field masks and object scopes. UI hiding is not evidence. |
| T-BASE-03 tenant isolation | Given two synthetic tenants and known foreign IDs, when reading/writing/searching/exporting/downloading or guessing IDs, then no foreign content, metadata/count or side effect is exposed. Test workers, aggregates and cached results too. |
| T-BASE-04 audit | Given a state-changing operation, when it commits, then the matching actor/tenant/action/reason/request reference is persisted; forbidden operations produce safe security telemetry. Audit-write failure cannot silently permit sensitive mutation. |
| T-BASE-05 concurrency | Given duplicate delivery, double tap, response loss or two conflicting actions, when retried/concurrent, then exactly one domain effect occurs or documented conflict is returned, with stable receipts. Changed payload under same key fails. |
| T-BASE-06 UX | Given each normal/loading/empty/error/success/denied/offline state, then recovery is explicit, validation is accessible and pending is distinguishable from accepted. Keyboard/screen reader and responsive checks pass for release screens. |
| T-BASE-07 recovery | Given process/worker/provider failure between persistence and delivery, then restart/retry restores a consistent outcome without duplicated notifications, financial posting or attendance events. |

Specific test batteries:

| Battery | Cases and acceptance evidence |
|---|---|
| Identity | Signup rollback leaves no orphan tenant; invite expiration/replay/resend invalidation; verified identity binding; reset account enumeration resistance; refresh rotation and replay; MFA challenge expiry and one-use recovery; session logout/revocation; membership removal prevents subsequent reads and queued jobs. |
| Employee | Duplicate code race yields one employee; normalized field validation; manager cycle and foreign tenant manager denied; date/probation boundaries; field read/write restrictions; custom fields cannot bypass salary masks; preview shows every import row error; commit matches preview once; concurrent edit conflicts; suspension/offboarding revokes access. |
| Files | Oversize/type mismatch/malware remains quarantined; malicious filename cannot select path; foreign object completion/download denied; expired URL fails; storage callback spoofing denied; verified status requires authorized reviewer. |
| Attendance happy path | Server time governs online punch; accepted event retains source/client/server evidence; Haversine/geospatial boundary fixtures verify server distance; receipt survives lost response; summaries trace to exact events/policy version. |
| Attendance edge cases | On-time/late/early/grace boundaries; night anchor date; split segments; repeated paid/unpaid breaks; open-break punch-out; forgotten out; shift reassignment; WFH/field/travel; holiday/week-off work; half-day/absence thresholds; overtime caps and approval. Expected numeric outputs require approved policy fixtures. |
| Location failure | Denied foreground location, approximate/no/stale GPS, inaccurate fix, outside radius, camera denied, low battery, device change, mock GPS and impossible travel produce the approved reject/review/fallback outcome, never automatic discipline. |
| Offline and time | App kill/restart preserves encrypted queue; airplane mode; duplicate/reordered/gapped events; altered signature/payload; excessive drift; stale GPS; revoked device; conflicting online session; timezone change and DST ambiguity. No pending event is shown as confirmed or silently backdated. |
| Approval/leave | Wrong approver/self-approval/delegation boundaries; competing terminal decisions; leave overlap with attendance; accrual idempotency; carry-forward/sandwich examples; cancellation reversal exactly once; no negative unauthorized balance; frozen period cannot change silently. |
| Payroll | Specialist-approved synthetic sample reconciles attendance+leave+holiday+adjustments to payable days and component totals exactly under agreed rounding; salary effective date and arrears boundaries; maker != checker; final settlement; lock/reopen versions; employee sees only own payslip; statutory config disabled until sign-off. |
| Operations | Provider timeout/outbox replay/dead letter, redacted telemetry, alert routing, failed migration recovery, encrypted backups and isolated restore with record counts and cross-collection consistency checks; measured RPO/RTO meet approved targets. |
| Performance | Proposed punch p95 <2 seconds excludes GPS acquisition; define network measurement point, concurrency, arrival burst, data volume, duration and error budget before execution. Source 99.9% availability is proposed, measured with explicit SLI and exclusions, not certified by one load test. |

Test layers: pure domain unit tests for rules; integration tests against a real compatible MongoDB replica set for transaction/index/race behavior; API schema/authorization tests; web E2E; Android real-device lifecycle/permissions/offline checks and agreed iOS compatibility checks; accessibility automation plus manual keyboard/screen-reader review; security scanning and independent release review; restore/load drills; product UAT. Mocks cannot establish tenant isolation or transaction safety.

Phase 1 exit: all in-scope T-01 and T-02 cases and applicable cross-cutting tests pass; two-tenant adversarial suite passes; CI lint/typecheck/unit/integration/web critical E2E and mobile smoke pass; privileged MFA, private upload and audit evidence reviewed; employee invitation-to-activation demo accepted; no open P0/P1 defect; no unresolved critical security finding; product/engineering/security approval recorded. Phase 1 is a synthetic-data staging milestone, not a production HR launch.

Release gates from sources: alpha login and punch with synthetic data and critical API tests; beta real-device shifts/breaks/GPS/offline/approvals/reports; release candidate zero P0/P1, independent security review, tested backup restore and rollback, approved sample payroll, approved notices and UAT; pilot limited site/cohort with staffed support; launch approval and handover. Track first 30 days with daily reconciliation, weekly defect review and support triage. No tests or sign-offs are claimed by this plan.

## Missing business decisions

| ID | Decision needed and proposed starting point | Owner | Needed before |
|---|---|---|---|
| D01 | Confirm Upasthiq name, whether the supplied Karmivra documents apply in full, source approval authority and MVP/deferred scope. All 74 requirements retained until explicitly deferred. | Product owner | Phase 1 approval |
| D02 | Confirm actual repository/location, Phase 1 boundary and stack. Proposal is new modular monolith in supplied empty workspace. Reconcile SOW vs ROAD timing and staffing. | Product/tech lead | Phase 1 start |
| D03 | Tenant model: one user in multiple companies? Self-service signup or platform-created tenants? Proposal global identity with tenant memberships, single pilot tenant, two synthetic test tenants. | Product/security | Identity schema |
| D04 | Email/mobile login meaning: password using verified phone or OTP? Identity provider vs owned auth; SMS country/credit costs; MFA methods and recovery/lockout, session duration, account linking. No silent selection of OTP. | Product/security | Auth implementation |
| D05 | Android minimum/device matrix, distribution, React Native native workflow, iOS compatibility criteria and offline secure storage/key support. | Product/mobile lead | Mobile scaffold |
| D06 | Hosting, region/residency, environment ownership, MongoDB Atlas, object storage, secrets/KMS, CI provider and allowed external subprocessors/budget. | Product/DevOps/privacy | Infrastructure configuration |
| D07 | Role/action/field matrix, hierarchy scope, HR salary visibility, auditor access, invite grantability, privileged MFA and support break-glass rules. | Product/HR/security | Authorization implementation |
| D08 | Approved privacy notice/legal basis and data-class retention, document required fields/types, mandatory vs optional personal fields, import format, scanner and mail provider. Synthetic data until real-data approval. | HR/privacy/product | File/profile contracts; real-data pilot later |
| D09 | Attendance policy precedence and changes mid-session; site vs employee timezone; eligibility without assigned shift; policy effective windows. Proposal snapshot resolved version and shift anchor. | HR/product | P2 rules |
| D10 | Geofence radius/type, accuracy threshold, stale fix age, boundary treatment and foreground permission fallback per site. | HR/mobile/product | GPS acceptance |
| D11 | Offline maximum age, drift tolerance, sequence gaps, device reinstall, stale capture treatment, accepted effective time vs manual review. | HR/security | Offline implementation |
| D12 | Paid/unpaid breaks, caps, open-break out, split/night overlap/rest rules, grace, rounding, half day/absence thresholds, missing-out deadline and auto-close consequence. | HR/payroll | Attendance calculations |
| D13 | WFH/field/travel eligibility/evidence, holiday/week-off pay treatment and assignment of overlapping schedules. | HR | Attendance acceptance |
| D14 | Correction windows/reasons/evidence, approver levels/delegation/escalation, self approval prohibition and emergency override, rejection/resubmission and lock reopening authority. | HR/payroll/security | Approvals |
| D15 | Device limit/trust/replacement, BYOD support, browser punching, selfie vs kiosk vs QR selection and fallback; explicitly exclude face recognition unless separately approved. | Product/HR/privacy | Device/capture work |
| D16 | Payroll scope/export destinations, pay components/formulas, rounding/proration, LOP/arrears/comp-off/overtime caps, cutoff/final settlement, checker authority, statutory specialist sign-off. | Payroll specialist/product | P4 |
| D17 | Leave types/units, accrual/carry-forward/expiry, negative balances, sandwich, cancellation and optional holidays. | HR | P3 |
| D18 | Pilot sites/users/peak punch burst/data size, performance SLI, RPO/RTO, backup retention and disaster recovery budget. | Product/DevOps | Load/restore design and release |
| D19 | Notification channels/preferences, escalation/quiet hours, export formats/schedules/retention, integration providers and accessibility acceptance owner. | Product/HR | P3 |
| D20 | Data access/correction/deletion handling, legal holds and immutable evidence policy, breach communication owners and approved privacy workflows. | Privacy/legal/security | Real employee pilot |
| D21 | Subscription plans/quotas, trial/suspension behavior, billing provider and whether billing integration is in initial release. Payment execution for payroll remains excluded. | Product | Commercial module |
| D22 | Existing data migration quality/volume, anonymized pilot/payroll sample, office coordinates and test devices. Unclean legacy migration excluded by SOW. | Client/HR | Import/pilot acceptance |
| D23 | Incident owners, support hours, response/resolution SLAs, contract parties/IP/warranty/jurisdiction and handover terms. | Product/legal/operations | Contract and production |
| D24 | Named product, engineering, QA, security, privacy and payroll reviewers; decision log location; Phase 1 acceptance owner, staffing and calendar commitment. | Product owner | Phase 1 planning approval |

D01–D08 and D24 require resolution at the indicated Phase 1 task gate. Architecture approval may authorize only a subset with explicit remaining holds; it never fills unanswered business rules. D18 need not block a local scaffold, but must be resolved before performance/recovery commitments. All numeric attendance settings stay unset until approved.

## Detailed Phase 1 development plan

Proposed duration: 3–4 engineering weeks after architecture and required decisions, assuming dedicated backend and frontend/mobile work plus QA, design and security support. This is a capacity assumption, not a promised date. Use two-week sprints with demos; reconcile with the overall baseline after actual staffing. This plan describes future work only.

| Task | Deliverable and affected proposed paths | Dependencies / estimated effort | Validation and exit |
|---|---|---|---|
| P1-01 | Baseline decisions, ADRs, role/field matrix, API examples and Phase 1 wireframes in docs/architecture and docs/decisions | D01–08,D24; tech lead/UX; M | Product/security approve scope and flows; no unresolved schema-blocking assumption |
| P1-02 | Initialize repository and workspace; apps/web,mobile,api,worker and packages/contracts,config; toolchain/lockfile | P1-01; engineering; M | Clean install/build in documented environment, web/mobile shell and API health smoke; dependency/license review |
| P1-03 | CI format/lint/typecheck/test/build/secret and dependency scan; synthetic fixtures; infra dev/staging configuration | P1-02,D06; DevOps/QA; M | Intentional failing check blocks merge; no committed secrets; reproducible CI results |
| P1-04 | JSON schemas and MongoDB schema/index migrations for tenant/identity/employee/audit/files/outbox, migration journal and recovery notes | P1-01–03; backend; M | Real replica-set integration; unique race tests; forward migration and recovery trial on synthetic data |
| P1-05 | Tenant context and authorization in packages/authz and API repository layer; platform boundary and field response masks | P1-04,D03,D07; backend/security; L | Two-tenant direct ID/search/bulk/aggregation tests, privilege escalation denial, salary/PII masking |
| P1-06 | Signup/provisioning, login/reset, invitation activation, MFA/recovery, refresh/revocation, suspension and login history in identity module + S01–04 | P1-05,D04; backend/web/mobile; L | T-01-001–006,008,010; token replay/expiry/race tests; mail failure retries via outbox |
| P1-07 | Roles/scopes, tenant/organization configuration and privacy acknowledgement UI/API; S03,S05,S09,S35 minimum | P1-05–06; backend/web; M | T-01-007,009; tenant provisioning rollback; role admin and consent version tests |
| P1-08 | Employee CRUD/lifecycle, hierarchy, employment assignments, contacts, custom field permissions/history; S06 and mobile self profile | P1-07,D08; backend/web/mobile; L | T-02-001–006,008,010; duplicate code/hierarchy/cross-tenant/field/stale-write checks |
| P1-09 | Private document upload/scanning/verification/expiry and import preview/commit; S07–08 | P1-08,file/scanner decisions; backend/web/QA; L | T-02-007,009; malware quarantine, scoped URLs, partial import policy and exact preview confirmation |
| P1-10 | Mobile invitation/login/MFA/privacy/profile/settings and secure session storage; dashboard shell without enabled punch | P1-06–09,D05; mobile; L | Android device smoke, permission explanation, restart/session revocation, denied/offline states; iOS agreed compatibility check |
| P1-11 | Audit queries and restricted UI, outbox delivery, structured redaction, alert baseline, dev/staging runbooks | P1-04–09; backend/DevOps; M | Audit atomicity, outbox restart/replay and no-PII-log tests; alert demo |
| P1-12 | Contract/E2E/isolation regression, accessibility, security review, synthetic staging demo, evidence report and Phase 2 readiness | P1-01–11; QA/product/security; L | All Phase 1 gates met, changed-file/test/known-issue report, product acceptance; attendance settings remain explicit open decisions |

Suggested sequence: week 1 contracts/tooling/schema/authz; week 2 identity/tenant flows and employee API; week 3 employee UI/files/import/mobile integration; week 4 contingency, review and acceptance. Parallel team work is a staffing proposal, not a request to delegate this discovery task. CI/test writing accompanies each feature, not only the final week. Integration delays, auth/provider choice or native-device setup can extend this estimate.

Phase 1 dependency impact: authentication and tenant context underpin every future module; employee IDs and employment assignments underpin shifts/attendance; file service supports evidence and payslips; audit/outbox support every command; roles and response DTOs govern all reports. Keep attendance/leave/payroll contracts behind domain boundaries, without introducing inactive calculations or guessed legal formulas.

Implementation procedure after approval: inspect actual relevant files and decision log again; create one issue with PRD IDs, scope, affected paths, dependency changes, contract and tests; make only required edits; validate inputs/errors/server authorization/tenant scope; run appropriate automated tests, lint and typecheck and security checks; report actual commands, results, changed files, migrations, remaining failures and recovery plan. Never delete working functionality or perform irreversible changes without approval. Preserve future manual changes and do not regenerate unrelated modules.

Rollback approach: additive schema evolution and feature flags where appropriate; reversible config/UI deployment; versioned migration journal; backups and explicit safe recovery for nonreversible data changes. Disable failing new features without deleting evidence or rolling back user data blindly. Any destructive migration or architectural replacement requires separate user approval.

## Evidence status and approval record

Repository inspection completed against the supplied empty workspace. Four source documents were read through their document XML; no embedded media or tracked changes were found in the extracted body. Content extraction supports requirement review; no claim of source document visual-layout review is made. No DOCX was modified or produced.

Requirements coverage is checked mechanically against the supplied PRD IDs. Source extraction and planning documents are the only created files. Application tests, lint, type checks, load tests, security scans, backup restores, UAT and legal review: not run/not performed. These remain implementation and release gates.

Approval record to complete: decision date; approver; accepted package version; accepted/deferred PRD IDs; D01–D08/D24 decisions or explicit task holds; team and delivery dates; approved architecture exceptions. Phase 1 status remains awaiting approval.
