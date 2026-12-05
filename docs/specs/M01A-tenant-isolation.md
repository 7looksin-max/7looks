# Spec M01A — organization, membership, branch scope, tenant isolation
IDs: R01-01, R01-08, R01-14, R15-01, R15-02, R30-02, R30-03, R30-06.
Actors: owner, admin, cashier (branch scoped), outsider (other tenant).
Rules (from PDF): deny by default; server-side authz; branch scope; revocation; invites retried without duplicate membership; audit immutable.
Data: organizations, users, roles, memberships(unique org+user), locations, membership_locations, audit_events. See packages/db/migrations/0001_tenancy.sql.
Acceptance tests (two tenants A,B):
1 A cannot read B rows (all tables) under RLS.
2 A cannot insert row pointing to B parent (composite FK).
3 No tenant set => zero rows.
4 Duplicate membership rejected; invite retry idempotent.
5 Branch-scoped member sees only assigned locations via has_location_access().
6 Audit UPDATE/DELETE rejected.
7 App role cannot bypass RLS.
Not covered yet: API layer, sessions/revocation, MFA, exports, jobs, caches, storage. Required before M01A gate (see RISKS).
