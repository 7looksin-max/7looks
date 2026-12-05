BEGIN;
-- Nothing sets email_verified_at yet (R01-02 not built): accept-invite stays closed until a privileged verifier exists.
ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
ALTER TABLE invites ADD COLUMN expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days';
COMMIT;
