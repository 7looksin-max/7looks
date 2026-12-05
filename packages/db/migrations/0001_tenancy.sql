BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_user') THEN CREATE ROLE app_user NOLOGIN NOBYPASSRLS; END IF; END $$;

CREATE TABLE organizations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, country char(2) NOT NULL, currency char(3) NOT NULL, timezone text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE roles(organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL DEFAULT gen_random_uuid(), name text NOT NULL, permissions text[] NOT NULL DEFAULT '{}', PRIMARY KEY(organization_id,id), UNIQUE(organization_id,name));
CREATE TABLE memberships(organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), role_id uuid NOT NULL, status text NOT NULL DEFAULT 'active' CHECK(status IN('invited','active','revoked')), org_wide boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(organization_id,id), UNIQUE(organization_id,user_id), FOREIGN KEY(organization_id,role_id) REFERENCES roles(organization_id,id));
CREATE TABLE locations(organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL DEFAULT gen_random_uuid(), name text NOT NULL, PRIMARY KEY(organization_id,id));
CREATE TABLE membership_locations(organization_id uuid NOT NULL, membership_id uuid NOT NULL, location_id uuid NOT NULL, PRIMARY KEY(organization_id,membership_id,location_id),
  FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id), FOREIGN KEY(organization_id,location_id) REFERENCES locations(organization_id,id));
CREATE TABLE audit_events(organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL DEFAULT gen_random_uuid(), actor_membership_id uuid, action text NOT NULL, target text, correlation_id uuid NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(organization_id,id));

CREATE FUNCTION current_org() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.org_id',true),'')::uuid $$;
CREATE FUNCTION has_location_access(m uuid, loc uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM memberships x WHERE x.organization_id=current_org() AND x.id=m AND x.status='active' AND (x.org_wide OR EXISTS(SELECT 1 FROM membership_locations ml WHERE ml.organization_id=x.organization_id AND ml.membership_id=x.id AND ml.location_id=loc))) $$;
CREATE FUNCTION audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit_events is append-only'; END $$;
CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION audit_immutable();

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['roles','memberships','locations','membership_locations','audit_events'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY; ALTER TABLE %I FORCE ROW LEVEL SECURITY', t,t);
  EXECUTE format('CREATE POLICY tenant ON %I USING (organization_id=current_org()) WITH CHECK (organization_id=current_org())', t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO app_user', t);
 END LOOP; END $$;
REVOKE UPDATE,DELETE ON audit_events FROM app_user;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY; ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON organizations USING (id=current_org());
CREATE POLICY create_org ON organizations FOR INSERT WITH CHECK (true);
GRANT SELECT,INSERT ON organizations,users TO app_user;
GRANT USAGE ON SCHEMA public TO app_user;
COMMIT;
