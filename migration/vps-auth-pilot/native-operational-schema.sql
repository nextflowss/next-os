-- Native storage for operational services. Apply in an isolated candidate only.
-- The existing nextos_native.client remains the canonical CRM source.
BEGIN;
CREATE TABLE nextos_native.operational_company (
 company_id text PRIMARY KEY CHECK(company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND payload->>'id' IS NOT NULL AND payload->>'id'=company_id),
 read_ready boolean NOT NULL DEFAULT false,
 manual_task_ready boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.operational_profile (
 company_id text NOT NULL REFERENCES nextos_native.operational_company(company_id),
 identity_id text NOT NULL,
 profile_id text NOT NULL CHECK(profile_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 PRIMARY KEY(company_id,identity_id),
 UNIQUE(company_id,profile_id),
 FOREIGN KEY(identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id),
 CHECK(payload->>'id' IS NOT NULL AND payload->>'id'=profile_id),
 CHECK(payload->>'empresa_id' IS NOT NULL AND payload->>'empresa_id'=company_id),
 CHECK(payload->>'user_id' IS NOT NULL AND payload->>'user_id'=identity_id)
);
CREATE TABLE nextos_native.operational_record (
 company_id text NOT NULL REFERENCES nextos_native.operational_company(company_id),
 resource text NOT NULL CHECK(resource IN ('Catalogo','Projeto','CicloMensal','Tarefa','PecaConteudo','Agenda','Contrato','Financeiro','ApontamentoHora','Patrimonio','SimulacaoDivisao')),
 record_id text NOT NULL CHECK(record_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(company_id,resource,record_id),
 CHECK(payload->>'id' IS NOT NULL AND payload->>'id'=record_id),
 CHECK(payload->>'empresa_id' IS NOT NULL AND payload->>'empresa_id'=company_id)
);
CREATE INDEX operational_record_scope ON nextos_native.operational_record(company_id,resource);
-- Append-only event for the specifically supported manual task operation.
-- Store only a pseudonymized command receipt and minimal original event metadata.
CREATE TABLE nextos_native.operational_task_command (
 company_id text NOT NULL REFERENCES nextos_native.operational_company(company_id),
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
 event_id uuid NOT NULL DEFAULT gen_random_uuid(),
 actor_id text NOT NULL,
 task_id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 event_status text NOT NULL CHECK(event_status IN ('pendente','em_andamento','concluida','cancelada')),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,command_id)
);
REVOKE ALL ON nextos_native.operational_company,nextos_native.operational_profile,nextos_native.operational_record,nextos_native.operational_task_command FROM PUBLIC;
-- Gate activation, importing canonical data and granting the runtime role
-- are independent reviewed operations. Never provision a production role here.
COMMIT;
