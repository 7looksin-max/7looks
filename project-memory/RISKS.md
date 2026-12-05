# Risks
R-1 No PostgreSQL, no network in authoring env: isolation tests WRITTEN, NOT RUN. No requirement is verified.
R-2 CSV gaps tracked as X-01..X-17 (requirements/extensions.json). Resolved by approval.
R-3 Resolved: org_wide flag approved.
R-4 CSV rows repeat module-level rules/acceptance per feature; per-feature acceptance not in baseline. R15 has 3 rows for 13 roles + 7 actions + sensitive controls: coarse.
R-5 PDF 01A (interviews, prototypes, 0-2 months) is wider than directive 01A (foundation slice). Treat directive as engineering subset.
R-6 No API layer, sessions, MFA, audit writer, QA/security independent review yet.
