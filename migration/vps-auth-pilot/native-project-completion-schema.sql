-- Candidate-only migration. Apply after native-module-lifecycle-schema.sql.
-- Duplicate historic expense keys must be reconciled rather than silently discarded.
BEGIN;
CREATE TABLE nextos_native.project_completion_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 write_ready boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX project_internal_cost_once ON nextos_native.operational_record
 (company_id,(payload->>'chave_idempotencia'))
 WHERE resource='Financeiro' AND payload->>'chave_idempotencia' LIKE 'custo-interno:projeto:%';
CREATE TABLE nextos_native.project_completion_receipt (
 company_id text NOT NULL,
 project_id text NOT NULL,
 command_id text NOT NULL,
 movement_id text,
 cost_cents bigint NOT NULL CHECK(cost_cents BETWEEN 0 AND 100000000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,project_id),
 UNIQUE(company_id,command_id),
 UNIQUE(company_id,movement_id),
 FOREIGN KEY(company_id,command_id) REFERENCES nextos_native.module_lifecycle_command(company_id,command_id),
 CHECK((cost_cents=0 AND movement_id IS NULL) OR (cost_cents>0 AND movement_id IS NOT NULL))
);
REVOKE ALL ON nextos_native.project_completion_gate,nextos_native.project_completion_receipt FROM PUBLIC;
COMMIT;
