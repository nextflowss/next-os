BEGIN;
CREATE SCHEMA nextos_auth;
REVOKE ALL ON SCHEMA nextos_auth FROM PUBLIC;
CREATE TABLE nextos_auth.identity (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(btrim(email))),
  password_hash text NOT NULL CHECK (password_hash ~ '^scrypt[.]v1[.][0-9a-f]{32}[.][0-9a-f]{64}$'),
  credential_version uuid NOT NULL DEFAULT gen_random_uuid(),
  enabled boolean NOT NULL DEFAULT false
);
CREATE FUNCTION nextos_auth.rotate_credential_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.password_hash IS DISTINCT FROM OLD.password_hash OR NEW.enabled IS DISTINCT FROM OLD.enabled THEN
    NEW.credential_version := gen_random_uuid();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER auth_identity_update BEFORE UPDATE ON nextos_auth.identity
  FOR EACH ROW EXECUTE FUNCTION nextos_auth.rotate_credential_version();
CREATE TABLE nextos_auth.membership (
  identity_id text NOT NULL REFERENCES nextos_auth.identity(id),
  company_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'commercial', 'finance', 'operations')),
  enabled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (identity_id, company_id)
);
CREATE TABLE nextos_auth.session (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  identity_id text NOT NULL REFERENCES nextos_auth.identity(id),
  credential_version uuid NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX nextos_auth_session_expiry ON nextos_auth.session (expires_at);
COMMIT;
