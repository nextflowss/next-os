BEGIN;
CREATE SCHEMA nextos_drive_consent;
REVOKE ALL ON SCHEMA nextos_drive_consent FROM PUBLIC;
CREATE TABLE nextos_drive_consent.flow (
  flow_hash text PRIMARY KEY CHECK(flow_hash ~ '^[a-f0-9]{64}$'),
  browser_hash text NOT NULL UNIQUE CHECK(browser_hash ~ '^[a-f0-9]{64}$'),
  company_id text NOT NULL CHECK(company_id ~ '^[A-Za-z0-9_-]{1,200}$'),
  actor_id text NOT NULL CHECK(actor_id ~ '^[A-Za-z0-9_-]{1,200}$'),
  session_ref text NOT NULL CHECK(session_ref ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  verifier_cipher text NOT NULL CHECK(length(verifier_cipher) BETWEEN 20 AND 4096),
  target jsonb NOT NULL CHECK(jsonb_typeof(target)='object'),
  code_cipher text CHECK(length(code_cipher) BETWEEN 20 AND 16384),
  UNIQUE(company_id,actor_id)
);
CREATE INDEX nextos_drive_consent_expires ON nextos_drive_consent.flow(expires_at);
COMMIT;
