# Risks
R-1 OPEN: Only DB + service layer tested (real PG 16, owner Mac). No HTTP/API, sessions, MFA, exports, jobs, caches. Nothing is Verified yet.
R-2 Resolved: CSV gaps tracked as X-01..X-17.
R-3 Resolved: org_wide flag approved.
R-4 CSV repeats module rules per feature; R15 has 3 rows for 13 roles + actions: coarse.
R-5 PDF 01A (interviews/prototypes) wider than directive 01A. Directive treated as engineering subset.
R-6 No independent QA/security review yet (see docs/reviews/M01A-review.md).
R-7 npm audit: 6 vulns (3 moderate, 1 high, 2 critical) untriaged.
R-8 users INSERT policy open for signup; revisit with auth design.
R-9 Accept-invite requires users.email_verified_at, but nothing sets it yet (R01-02 verify email not built; app_user cannot UPDATE users by design). Accept is closed to real users until a privileged verifier exists.
R-10 Typecheck added in step 3, not yet run by owner/CI.
R-11 create_session() is executable by app_user: a bug in the API process could mint sessions. Split auth role when OIDC lands.
R-12 No login/OIDC: sessions can only be issued by server code (tests). Real users cannot sign in yet.
R-13 Not built: rate limiting (R30-11), Idempotency-Key header, MFA/passkeys (R30-01), devices/login history (R30-05), org picker (GET my memberships).
R-14 Step 4 (HTTP layer) unrun until owner pastes results; depends on step 3 being applied and green.
R-15 npm audit (prod deps, 2026-12-05): 6 vulns (1 critical, 3 high, 2 moderate), all in fastify 4.28.1 / find-my-way, pulled in by @nestjs/platform-fastify 10.4.15. Listed advisories include schema/content-type validation bypass (we validate by hand, no Fastify schemas), a DoS, host/proto spoofing, and malformed URLs reaching not-found handlers. Impact on this code NOT verified. Fix = upgrade Nest/Fastify major version (breaking). Plan: separate PR + full test rerun, needs owner approval. Do not use `npm audit fix --force` blindly.
R-16 Typecheck result for the merged code not yet reported by owner. CI result for the PR not yet reported.
R-17 stock_balances is writable by app_user (needed for the projection trigger and reservations). Invariants rely on CHECK constraints + reconcile(); tighten with SECURITY DEFINER functions later.
R-18 01B-1 has no HTTP routes or UI yet (service layer only).
R-19 Gate 01A approved by owner on 2026-12-05 WITH open items: CI result unreported, no independent review, Fastify audit (R-15).
