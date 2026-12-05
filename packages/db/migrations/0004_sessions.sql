BEGIN;
-- Sessions: opaque token, only its SHA-256 hash is stored. app_user has NO table access;
-- it can only call the SECURITY DEFINER functions below.
CREATE TABLE sessions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz);
CREATE INDEX sessions_user ON sessions(user_id);
REVOKE ALL ON sessions FROM PUBLIC;

CREATE FUNCTION create_session(p_user uuid, p_hash text, p_ttl_seconds int) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  INSERT INTO sessions(user_id,token_hash,expires_at) VALUES (p_user,p_hash, now() + make_interval(secs => p_ttl_seconds)) RETURNING id $$;

CREATE FUNCTION session_user_for(p_hash text) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  UPDATE sessions SET last_seen_at = now() WHERE token_hash = p_hash AND revoked_at IS NULL AND expires_at > now() RETURNING user_id $$;

CREATE FUNCTION revoke_session(p_hash text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH r AS (UPDATE sessions SET revoked_at = now() WHERE token_hash = p_hash AND revoked_at IS NULL RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM r) $$;

CREATE FUNCTION revoke_user_sessions(p_user uuid) RETURNS int
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH r AS (UPDATE sessions SET revoked_at = now() WHERE user_id = p_user AND revoked_at IS NULL RETURNING 1)
  SELECT count(*)::int FROM r $$;

REVOKE EXECUTE ON FUNCTION create_session(uuid,text,int), session_user_for(text), revoke_session(text), revoke_user_sessions(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_session(uuid,text,int), session_user_for(text), revoke_session(text), revoke_user_sessions(uuid) TO app_user;
COMMIT;
