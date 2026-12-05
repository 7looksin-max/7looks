# Independent review checklist (reviewer must not be the author of the code)
Reviewer: ______ Date: ______
1. RLS: open packages/db/migrations; confirm every table with organization_id has ENABLE+FORCE RLS and a policy; confirm users, invites covered.
2. Role: app_user is NOBYPASSRLS, not table owner in production. Confirm the production API login role is a member of app_user only.
3. Tenant source: grep apps/api for orgId usage; confirm tenant only reaches withTenant (membership check) or acceptInvite (verified email + invite match).
4. Error leakage: confirm 403/404 responses never say why (member vs unknown org).
5. Sessions: confirm only hashes stored, token entropy 256 bit, expiry enforced, create_session exposure (R-11).
6. Invites: try inviting a stronger role; try accepting someone else's invite; try expired.
7. Audit: confirm UPDATE/DELETE blocked, events written for create org/location/invite/join/revoke.
8. Secrets: no credentials in repo; .env ignored; DATABASE_URL only from environment.
9. Try to break it: two orgs, two users, replay requests with swapped X-Org-Id and tokens.
10. Dependencies: review R-15 and decide upgrade plan.
Findings: ______
