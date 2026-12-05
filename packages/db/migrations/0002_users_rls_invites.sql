BEGIN;
-- Fix: users table leaked all emails to any tenant.
ALTER TABLE users ENABLE ROW LEVEL SECURITY; ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_read ON users FOR SELECT USING (
  id = NULLIF(current_setting('app.user_id',true),'')::uuid
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.organization_id = current_org()));
CREATE POLICY users_insert ON users FOR INSERT WITH CHECK (true); -- pre-auth signup; authz is in the service layer

-- Fix: an org can only be inserted when the tenant context already equals its id.
DROP POLICY create_org ON organizations;
CREATE POLICY create_org ON organizations FOR INSERT WITH CHECK (id = current_org());

-- R01-14: invitations without user lookup (no email-existence oracle across tenants).
CREATE TABLE invites(
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email text NOT NULL, role_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','cancelled')),
  invited_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id,id),
  FOREIGN KEY (organization_id,role_id) REFERENCES roles(organization_id,id),
  FOREIGN KEY (organization_id,invited_by) REFERENCES memberships(organization_id,id));
CREATE UNIQUE INDEX invites_pending_email ON invites(organization_id, lower(email)) WHERE status='pending';
ALTER TABLE invites ENABLE ROW LEVEL SECURITY; ALTER TABLE invites FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON invites USING (organization_id=current_org()) WITH CHECK (organization_id=current_org());
GRANT SELECT,INSERT,UPDATE ON invites TO app_user;
COMMIT;
