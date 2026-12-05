# 7Looks Phase 01 — Claude Code implementation brief

Use the companion master PDF and CSV as the scope baseline. All 30 Retail modules, ten interfaces, Core and Super Admin remain Phase 01. Never silently remove requirements.

## Working rules
- Inspect repository and existing conventions before editing. Create ADRs, requirement traceability and a milestone plan. Ask only for blocking decisions.
- Use TypeScript monorepo, Next.js, NestJS/Fastify, PostgreSQL, Drizzle, Redis/BullMQ, Expo and Tauri unless an approved ADR changes them.
- Implement tenant-scoped authorization and composite foreign keys first; use real data, no fake dashboards or inert buttons.
- Money uses decimal and balanced journals; inventory uses immutable movements; payments use provider adapters, idempotency and reconciliation.
- Implement theme inheritance, validated semantic tokens, draft/publish/rollback, accessibility and historical document snapshots.
- Use uploaded brand identity adapted to SaaS: white, black, lavender, mint; Outfit/Inter; legacy orange/purple preset.
- Implement offline durable queues, device identity, conflict review and crash recovery. Never assume offline card support.
- For each checklist ID create a feature spec with actor, preconditions, state transitions, API schema, data model, permissions, errors, acceptance tests and observability. Mark complete only with passing evidence.
- Keep unvalidated country packs, payment integrations and hardware disabled. Do not claim certification.
- Run lint, typecheck, unit, integration, contract, E2E, accessibility, tenant isolation and migration tests before merging. No secrets in repo.

## Execution order
1. Discovery and ADRs; scaffold monorepo, CI, environments, identity, tenancy, audit, design tokens and entitlements.
2. Catalogue, inventory, procurement, POS, payment, invoice, cash register, offline and hardware vertical slices.
3. Finance, HR, CRM, loyalty, promotions, reports, multi-store and Super Admin.
4. Storefront, omnichannel, fulfillment and remaining interfaces.
5. AI, automation, franchise, developer platform, enterprise deployment and validated country packs.
6. Release readiness: restore drill, security review, pilot sign-off, reconciliation, support runbooks and complete traceability.

At each milestone report files changed, migrations, tests executed, evidence, unresolved risks and next dependency. Do not mark a feature done merely because its UI exists.

## First task
Create the repository architecture and ADRs, then implement a tested organization membership and tenant isolation vertical slice. Stop for review before expanding to transaction modules.
