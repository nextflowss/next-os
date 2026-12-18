-- Offline operator only, not part of the runtime schema/bootstrap or role grants.
BEGIN;
CREATE TABLE nextos_portal_pilot.client_pdf_staging (
 candidate_id text PRIMARY KEY CHECK(candidate_id ~ '^[a-f0-9]{64}$'),
 company_id text NOT NULL,
 client_id text NOT NULL,
 scope_type text NOT NULL CHECK(scope_type IN ('cycle','project')),
 scope_id text NOT NULL,
 generation_id text NOT NULL,
 source_version text NOT NULL,
 link_hash text NOT NULL CHECK(link_hash ~ '^[a-f0-9]{64}$'),
 object_id text NOT NULL UNIQUE CHECK(object_id ~ '^[a-f0-9]{64}$'),
 pdf_sha256 text NOT NULL CHECK(pdf_sha256 ~ '^[a-f0-9]{64}$'),
 proof_sha256 text NOT NULL CHECK(proof_sha256 ~ '^[a-f0-9]{64}$'),
 byte_length integer NOT NULL CHECK(byte_length BETWEEN 5 AND 12582912),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,client_id,scope_type,scope_id,generation_id,source_version,link_hash)
);
REVOKE ALL ON nextos_portal_pilot.client_pdf_staging FROM PUBLIC;
COMMIT;
