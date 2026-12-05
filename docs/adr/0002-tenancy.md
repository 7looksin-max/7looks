# ADR-0002 Tenancy and isolation
Status: Accepted (owner, session 1).
- tenant_id (organization_id) on every tenant table; UUID keys.
- Composite FKs (organization_id, id) so cross-tenant refs are impossible.
- RLS as defense in depth. App role NOLOGIN-inheritor, no BYPASSRLS, not table owner. Tenant set per transaction via set_config('app.org_id', ..., true) AFTER server verifies membership.
- audit_events append-only (trigger blocks UPDATE/DELETE).
- Branch scope via membership_locations; no rows = org-wide only if role allows (decision open, see RISKS R-3).
