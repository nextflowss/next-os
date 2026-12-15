-- Candidate only. Canonical CRM data is distinct from the derived listing.
-- No production credentials, role activation or automatic data import.
BEGIN;
CREATE SCHEMA nextos_native;
REVOKE ALL ON SCHEMA nextos_native FROM PUBLIC;
CREATE TABLE nextos_native.client (
 company_id text NOT NULL CHECK(company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 client_id text NOT NULL CHECK(client_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 9007199254740991),
 PRIMARY KEY(company_id,client_id),
 CHECK(jsonb_typeof(payload->'id')='string' AND payload->>'id' IS NOT NULL AND payload->>'id'=client_id),
 CHECK(jsonb_typeof(payload->'empresa_id')='string' AND payload->>'empresa_id' IS NOT NULL AND payload->>'empresa_id'=company_id),
 CHECK(jsonb_typeof(payload->'nome')='string' AND payload->>'nome' IS NOT NULL AND char_length(btrim(payload->>'nome')) BETWEEN 1 AND 200),
 CHECK(jsonb_typeof(payload->'tipo_pessoa')='string' AND payload->>'tipo_pessoa' IS NOT NULL AND payload->>'tipo_pessoa' IN ('pf','pj')),
 CHECK(jsonb_typeof(payload->'status')='string' AND payload->>'status' IS NOT NULL AND payload->>'status' IN ('lead','ativo','pausado','encerrado')),
 CHECK(NOT (payload ? 'arquivado') OR jsonb_typeof(payload->'arquivado')='boolean')
);
CREATE TABLE nextos_native.crm_gate (
 company_id text PRIMARY KEY CHECK(company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 write_ready boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.crm_write_grant (
 company_id text NOT NULL,
 identity_id text NOT NULL,
 PRIMARY KEY(company_id,identity_id),
 FOREIGN KEY(company_id,identity_id) REFERENCES nextos_read_model.staff_client_grant(company_id,identity_id)
);
-- Durable mutation receipts: no raw client names, contacts, documents, request
-- bodies, passwords or session tokens. HMAC key is held outside the database.
CREATE TABLE nextos_native.crm_command (
 company_ref text NOT NULL CHECK(company_ref ~ '^[a-f0-9]{64}$'),
 actor_ref text NOT NULL CHECK(actor_ref ~ '^[a-f0-9]{64}$'),
 command_id uuid NOT NULL,
 client_ref text NOT NULL CHECK(client_ref ~ '^[a-f0-9]{64}$'),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 revision bigint NOT NULL CHECK(revision>0),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_ref,actor_ref,command_id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA nextos_native FROM PUBLIC;
-- Provision reviewed roles outside this migration. The runtime must never be
-- owner, grant writer, readiness administrator, or backup reader.
COMMIT;
