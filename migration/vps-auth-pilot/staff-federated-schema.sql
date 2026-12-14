-- Apply only after schema.sql in an isolated database. No real accounts seeded.
BEGIN;
ALTER TABLE nextos_auth.identity ALTER COLUMN password_hash DROP NOT NULL;
CREATE TABLE nextos_auth.federated_identity (
  provider text NOT NULL CHECK (provider IN ('google','microsoft','apple')),
  issuer text NOT NULL CHECK (issuer LIKE 'https://%'),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
  identity_id text NOT NULL REFERENCES nextos_auth.identity(id),
  enabled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (provider,issuer,subject)
);
-- Binding changes revoke outstanding sessions via the existing credential version.
CREATE FUNCTION nextos_auth.revoke_federated_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE nextos_auth.identity SET credential_version=gen_random_uuid() WHERE id=OLD.identity_id;
  IF TG_OP='UPDATE' THEN
    IF NEW.identity_id IS DISTINCT FROM OLD.identity_id THEN
      UPDATE nextos_auth.identity SET credential_version=gen_random_uuid() WHERE id=NEW.identity_id;
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER federated_identity_change AFTER UPDATE OR DELETE ON nextos_auth.federated_identity
FOR EACH ROW EXECUTE FUNCTION nextos_auth.revoke_federated_sessions();
COMMIT;
