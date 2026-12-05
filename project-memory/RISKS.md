# Risks
R-1 No PostgreSQL, no network in authoring env: isolation tests WRITTEN, NOT RUN. No requirement is verified.
R-2 CSV gaps: no IDs for Core, marketing site, reseller portal, entitlements, 10 interfaces, theme system, localization. Needs approval how to track (proposed IDs X-*).
R-3 Open: should org_wide membership be an explicit flag (used) or role permission? Needs decision.
R-4 CSV rows repeat module-level rules/acceptance per feature; per-feature acceptance not in baseline. R15 has 3 rows for 13 roles + 7 actions + sensitive controls: coarse.
R-5 PDF 01A (interviews, prototypes, 0-2 months) is wider than directive 01A (foundation slice). Treat directive as engineering subset.
R-6 No API layer, sessions, MFA, audit writer, QA/security independent review yet.
