# Risks
R-1 OPEN: Only DB + service layer tested (real PG 16, owner Mac). No HTTP/API, sessions, MFA, exports, jobs, caches. Nothing is Verified yet.
R-2 Resolved: CSV gaps tracked as X-01..X-17.
R-3 Resolved: org_wide flag approved.
R-4 CSV repeats module rules per feature; R15 has 3 rows for 13 roles + actions: coarse.
R-5 PDF 01A (interviews/prototypes) wider than directive 01A. Directive treated as engineering subset.
R-6 No independent QA/security review yet (see docs/reviews/M01A-review.md).
R-7 npm audit: 6 vulns (3 moderate, 1 high, 2 critical) untriaged.
R-8 users INSERT policy open for signup; revisit with auth design.
