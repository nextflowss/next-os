-- Additive candidate storage. Only enable after full snapshot reconciliation.
BEGIN;
ALTER TABLE nextos_native.operational_record DROP CONSTRAINT operational_record_resource_check;
ALTER TABLE nextos_native.operational_record ADD CONSTRAINT operational_record_resource_check
 CHECK(resource IN ('Catalogo','Projeto','CicloMensal','Tarefa','PecaConteudo','Agenda','Contrato','Financeiro','ApontamentoHora','Patrimonio','SimulacaoDivisao','RoteiroGeracao','RoteiroControle'));
ALTER TABLE nextos_native.daily_maintenance_gate ADD COLUMN evidence_ready boolean NOT NULL DEFAULT false;
-- Neither the original 500-row legacy limit nor a partial import may silently
-- authorize the worker. Existing readiness flags are not upgraded here.
CREATE TABLE nextos_native.daily_maintenance_event (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id text NOT NULL,
 business_date date NOT NULL,
 resource text NOT NULL CHECK(resource IN ('CicloMensal','Projeto','Tarefa','PecaConteudo')),
 record_id text NOT NULL CHECK(record_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 event_kind text NOT NULL CHECK(event_kind IN ('write','original_event')),
 action text NOT NULL CHECK(action IN ('create','update')),
 fields jsonb NOT NULL CHECK(jsonb_typeof(fields)='array'),
 original_command text NOT NULL DEFAULT '',
 original_correlation text NOT NULL DEFAULT '',
 occurred_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(company_id,business_date) REFERENCES nextos_native.daily_maintenance_job(company_id,business_date)
);
CREATE TABLE nextos_native.cycle_drive_outbox (
 company_id text NOT NULL,
 cycle_id text NOT NULL CHECK(cycle_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 client_id text NOT NULL CHECK(client_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 month_ref text NOT NULL CHECK(month_ref ~ '^\d{4}-(0[1-9]|1[0-2])$'),
 business_date date NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','delivered','blocked')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,cycle_id),
 FOREIGN KEY(company_id,business_date) REFERENCES nextos_native.daily_maintenance_job(company_id,business_date)
);
REVOKE ALL ON nextos_native.daily_maintenance_event,nextos_native.cycle_drive_outbox FROM PUBLIC;
COMMIT;
