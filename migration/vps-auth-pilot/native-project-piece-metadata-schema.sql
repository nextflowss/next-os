-- Candidate only: no gate rows, activation, grants or backfill.
BEGIN;
CREATE TABLE nextos_native.project_piece_metadata_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 write_ready boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.project_piece_metadata_event (
 company_id text NOT NULL,
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
 actor_id text NOT NULL,
 resource text NOT NULL DEFAULT 'PecaConteudo' CHECK(resource='PecaConteudo'),
 piece_id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 revision bigint NOT NULL CHECK(revision>0),
 title_changed boolean NOT NULL,
 caption_changed boolean NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,command_id),
 FOREIGN KEY(company_id,resource,piece_id) REFERENCES nextos_native.operational_record(company_id,resource,record_id)
);
REVOKE ALL ON nextos_native.project_piece_metadata_gate,nextos_native.project_piece_metadata_event FROM PUBLIC;
COMMIT;
