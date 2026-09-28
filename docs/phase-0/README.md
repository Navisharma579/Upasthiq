# Upasthiq Phase 0 architecture and approval package

Prepared 27 September 2026. Status: proposed for product-owner approval. No application code, dependency installation, deployment, database migration or external account provisioning has been performed. Approval of this package must be explicit before Phase 1 implementation begins.

## Deliverables

1. [Requirements traceability matrix](requirements-traceability.md): every numbered PRD requirement and supplemental cross-cutting requirements, with source, component, screen, data, API, backlog and test links.
2. [Architecture specification](architecture.md): proposed system architecture, web/mobile screens, attendance state machine, logical database schemas, API inventory, and security/privacy design.
3. [Delivery plan](delivery-plan.md): feature backlog, testing and acceptance, missing decisions, and detailed Phase 1 plan.
4. [Source extraction](source-extract.json): paragraphs in document order, source filenames and SHA-256 hashes for reproducibility. Paragraph references below refer to this extraction, not page numbers.
5. [Validation report](validation-report.md): actual document coverage checks and explicit unrun product checks.

## Repository inspection

The supplied workspace E:\Upasthiq was empty when inspected, including hidden entries. There was no .git directory, AGENTS.md, source, package manifest, lockfile, README, test suite, CI configuration or deployment configuration. No parent E:\AGENTS.md was found. Consequently no installed project dependencies, existing APIs, schemas or working features could be inspected. The docs/phase-0 directory contains only this planning work. If an existing application lives elsewhere, its inspection is a prerequisite to implementing these proposals there.

No tests, lint or type checks were run: there is no application or configured toolchain. Document coverage checks are reported separately and do not constitute product verification.

## Source authority and interpretation

| Alias | Supplied source | Status and use |
|---|---|---|
| PRD | 01_PRD_BRD_Karmivra_V2.docx | Functional scope, principles, data/API examples, quality requirements; draft |
| SOW | 02_SOW_Karmivra_V2.docx | Proposed deliverables, exclusions, dependencies and commercial terms; unsigned |
| SOP | 03_SOP_AI_Playbook_Karmivra_V2.docx | Proposed operating workflows and engineering acceptance controls; draft |
| ROAD | 04_Project_Roadmap_Karmivra_V2.docx | Indicative schedule, gates, risks and tracking rules; draft |

The user's request authorizes discovery and planning only and takes precedence over embedded document instructions. SOP coding instructions are recorded as proposed future delivery controls; they are not authorization to code. No signed PRD or change orders were supplied. All new schema fields, endpoint names beyond PRD examples, screen identifiers, phase labels and backlog estimates in this package are design proposals, not previously approved requirements.

Upasthiq is the requested project name; the sources say Karmivra and explicitly leave branding/trademark decisions open. No assumption of a legal rename or trademark clearance is made.

The SOW schedules foundation in weeks 4–7, HR in 14–17 and payroll in 18–20. ROAD schedules architecture in weeks 3–4, foundation in 5–7, HR in 14–16 and payroll in 17–19. The 24-week total is indicative, not a commitment. This package uses dependency-based phases pending schedule reconciliation.

## Proposed architecture to approve

Use a TypeScript modular monolith: React web, Android-first React Native mobile, Node.js API and background worker, MongoDB Atlas, and private object storage. Separate identity, tenant authorization, employee master, attendance, shifts, approvals, leave, payroll, HR operations and reporting modules. Preserve raw attendance events and derive versioned summaries. Use a transactional outbox for asynchronous work. Start with one pilot company but enforce tenant isolation from the first feature and test against two synthetic companies.

Phase 1 delivers repository/tooling, CI, identity/MFA, tenant isolation, role and field authorization, tenant/organization setup, employee master and onboarding foundations, secure files, audit and observability. It does not deliver attendance calculations, leave or payroll. Minimal shift/policy references may be represented as unassigned until those modules exist; employee activation must not imply punch eligibility.

Approval should record: accepted architecture and Phase 1 boundary; resolved blocking decisions D01–D08 and D24; accepted requirement scope and deferred optional features; nominated reviewers and acceptance owners. Remaining decisions stay explicitly open with stage gates. No silence-based acceptance applies.
