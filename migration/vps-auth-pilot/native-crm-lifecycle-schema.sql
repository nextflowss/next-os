-- Candidate only. Apply after native-crm-schema.sql; no gate activation.
BEGIN;
CREATE TABLE nextos_native.crm_lifecycle_command (
 company_id text NOT NULL,
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
 actor_id text NOT NULL,
 action text NOT NULL CHECK(action IN ('create','update','archive','restore')),
 client_id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 revision bigint NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,command_id),
 FOREIGN KEY(company_id,client_id) REFERENCES nextos_native.client(company_id,client_id)
);
REVOKE ALL ON nextos_native.crm_lifecycle_command FROM PUBLIC;
COMMIT;
