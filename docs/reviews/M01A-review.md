# M01A review notes — AUTHOR SELF-REVIEW, NOT independent
No agent delegation was available, so no independent QA/security review has happened. Needs a human or separate reviewer.
Found and fixed by author: (1) app_user lacked schema USAGE (test run 1 failed 3/8). (2) users table leaked all emails (0002).
Open gaps: no HTTP layer; no real sessions table (revocation = membership status checked each call); no MFA; no rate limiting;
exports, background jobs, caches, storage, search, AI retrieval untested for isolation; users INSERT policy is open (signup);
no idempotency-key on createOrganization; invite accept flow missing; no migration-on-representative-data or restore test; no typecheck/lint step yet;
npm audit shows 6 vulnerabilities in dev deps, not yet triaged.
