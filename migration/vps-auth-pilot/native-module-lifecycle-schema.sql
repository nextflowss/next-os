-- Candidate only. Install after native-operational-schema.sql.
BEGIN;
CREATE TABLE nextos_native.module_lifecycle_gate (
 company_id text NOT NULL REFERENCES nextos_native.operational_company(company_id),
 resource text NOT NULL CHECK(resource IN ('Contrato','Projeto','Tarefa')),
 write_ready boolean NOT NULL DEFAULT false,
 PRIMARY KEY(company_id,resource)
);
CREATE TABLE nextos_native.module_lifecycle_command (
 company_id text NOT NULL, resource text NOT NULL, record_id text NOT NULL,
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
 actor_id text NOT NULL, action text NOT NULL CHECK(action IN ('create','update','archive','restore')),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 revision bigint NOT NULL CHECK(revision>0),
 responsible_before text, responsible_after text,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,command_id),
 FOREIGN KEY(company_id,resource,record_id) REFERENCES nextos_native.operational_record(company_id,resource,record_id)
);
REVOKE ALL ON nextos_native.module_lifecycle_gate,nextos_native.module_lifecycle_command FROM PUBLIC;
COMMIT;
