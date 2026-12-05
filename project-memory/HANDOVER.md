# Handover (session 1, step 2)
Run 1 (real PG 16.16): 5/8 passed; fixed app_user USAGE grant -> 8/8 passed (DB layer).
Step 2 added (UNRUN until owner runs): 0002 migration (users RLS, org insert policy, invites), modules/core/tenancy.ts, tests/core/tenancy.test.ts (11 tests), vitest.config.ts (serial files).
Run: export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"; DATABASE_URL=postgres://localhost/7looks_iso npm run test:isolation
Next: paste results; fix; HTTP layer (NestJS/Fastify), sessions, accept-invite, independent review, then 01A gate.
