-- Candidate-only finance settlement migration; no gate activation here.
BEGIN;
CREATE TABLE nextos_native.operational_finance_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 settlement_ready boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.operational_finance_command (
 company_id text NOT NULL REFERENCES nextos_native.operational_company(company_id),
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9:_-]{8,110}$'),
 actor_id text NOT NULL,
 source_id text NOT NULL,
 movement_id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 cash_event_id uuid NOT NULL DEFAULT gen_random_uuid(),
 source_event_id uuid NOT NULL DEFAULT gen_random_uuid(),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,command_id),
 UNIQUE(company_id,movement_id)
);
-- Restores containing conflicting movement keys must be reconciled first.
CREATE UNIQUE INDEX operational_finance_active_key ON nextos_native.operational_record(company_id,(payload->>'chave_idempotencia'))
 WHERE resource='Financeiro' AND payload->>'baixa_tipo' IN ('parcial','total','estorno')
 AND COALESCE(payload->>'arquivado','false')='false'
 AND NULLIF(payload->>'chave_idempotencia','') IS NOT NULL;
-- A second active reversal of the same original movement is never legal.
CREATE UNIQUE INDEX operational_finance_one_reversal ON nextos_native.operational_record(company_id,(payload->>'baixa_estorno_de_id'))
 WHERE resource='Financeiro' AND payload->>'baixa_tipo'='estorno'
 AND COALESCE(payload->>'arquivado','false')='false'
 AND NULLIF(payload->>'baixa_estorno_de_id','') IS NOT NULL;
REVOKE ALL ON nextos_native.operational_finance_gate,nextos_native.operational_finance_command FROM PUBLIC;
COMMIT;
