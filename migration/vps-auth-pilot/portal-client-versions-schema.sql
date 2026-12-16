-- Additive; reviewed operator owns inserts. No data, role, link or approval changes.
BEGIN;
CREATE TABLE nextos_portal_pilot.approved_client_pdf_version (
 link_hash text NOT NULL,
 company_id text NOT NULL,
 client_id text NOT NULL,
 scope_type text NOT NULL CHECK (scope_type IN ('cycle','project')),
 scope_id text NOT NULL,
 version_id uuid NOT NULL,
 generation_id text NOT NULL CHECK (generation_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 source_version text NOT NULL CHECK (source_version ~ '^[A-Za-z0-9_-]{1,120}$'),
 object_id text NOT NULL CHECK (object_id ~ '^[a-f0-9]{64}$'),
 approved_at timestamptz NOT NULL,
 revoked_at timestamptz,
 PRIMARY KEY(link_hash,version_id),
 UNIQUE(link_hash,generation_id,source_version),
 UNIQUE(object_id),
 FOREIGN KEY(link_hash,company_id,client_id,scope_type,scope_id)
 REFERENCES nextos_portal_pilot.access_link(link_hash,company_id,client_id,scope_type,scope_id)
);
REVOKE ALL ON nextos_portal_pilot.approved_client_pdf_version FROM PUBLIC;
COMMIT;
