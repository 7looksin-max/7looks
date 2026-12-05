# 7Looks — project instructions
Baseline: source-documents/ (PDF plan, CSV 457 IDs, MD brief). Never edit them. requirements/baseline.json = CSV copy; never overwrite with assumptions.
Rules: deny by default; tenant from verified membership only; decimal money; immutable ledgers; no secrets; no fake test output; verified only with real passing evidence in requirements/evidence.json.
Session start: read this, project-memory/HANDOVER.md, git status, RISKS.md. Session end: update HANDOVER + evidence.
Stack: TS monorepo, Next.js, NestJS/Fastify, PostgreSQL+Drizzle, Redis/BullMQ, Expo, Tauri (ADR-0001).
