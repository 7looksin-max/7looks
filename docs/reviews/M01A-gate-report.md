# Milestone 01A gate report (draft, awaiting owner decision)
Date: 2026-12-05. Verified requirements: 0 of 457 (+17 X-*). In development: 8.

## Real evidence
- npm run test:isolation on owner's Mac, PostgreSQL 16, exit=0: 39/39 passed (4 files).
- Not seen: typecheck output of merged code; GitHub CI result.

## What is proven (tests exist and passed)
- Tenant isolation at database level (RLS on every tenant table incl. users), composite FKs, append-only audit, app role cannot bypass RLS, sessions table unreadable by app role.
- Service layer: tenant taken only from verified active membership; deny by default; no privilege escalation through invites; branch scope; immediate revocation; idempotent invite; accept-invite with verified email, expiry, no cross-tenant use.
- HTTP layer (NestJS + Fastify): auth required, problem+json, correlation id, server-side validation, cross-tenant 403/404, logout, expired session.
Slice-to-ID mapping (R01-01, R01-08, R01-14, R15-01, R15-02, R30-02, R30-03, R30-06) is the author's; check against the feature text in requirements/baseline.json.

## What is NOT done (so nothing is Verified)
- No login/OIDC, MFA, passkeys, login history, device list, rate limiting, Idempotency-Key.
- No email verification flow (accept-invite closed to real users).
- No UI, no onboarding wizard, no role-management endpoints, no audit read API.
- No isolation tests for storage, jobs, exports, search, caches (those features do not exist yet).
- Design tokens file exists; contrast check (WCAG) not run. Theme system not built.
- No backup/restore drill. No independent QA/security review (author self-review only).
- Dependency audit open (R-15).

## Recommendation
Do NOT start 01B until: (1) typecheck clean confirmed, (2) CI green, (3) independent review of docs/reviews/M01A-independent-review-checklist.md, (4) decision on R-15. Then approve the gate.

## Decision requested from owner
[ ] Approve gate and start 01B  [ ] Approve with conditions: ____  [ ] Reject
