-- Offline QA only. No grants, gate rows or runtime activation.
BEGIN;
CREATE TABLE nextos_native.cycle_reconciliation_gate (
 company_id text NOT NULL,
 cycle_id text NOT NULL,
 resource text NOT NULL DEFAULT 'CicloMensal' CHECK(resource='CicloMensal'),
 enabled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(company_id,cycle_id),
 FOREIGN KEY(company_id,resource,cycle_id) REFERENCES nextos_native.operational_record(company_id,resource,record_id)
);
CREATE TABLE nextos_native.cycle_reconciliation_receipt (
 company_id text NOT NULL,
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
 cycle_id text NOT NULL,
 resource text NOT NULL DEFAULT 'CicloMensal' CHECK(resource='CicloMensal'),
 actor_id text NOT NULL CHECK(actor_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 effects jsonb NOT NULL CHECK(jsonb_typeof(effects)='array'),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,command_id),
 FOREIGN KEY(company_id,resource,cycle_id) REFERENCES nextos_native.operational_record(company_id,resource,record_id)
);
REVOKE ALL ON nextos_native.cycle_reconciliation_gate,nextos_native.cycle_reconciliation_receipt FROM PUBLIC;
COMMIT;
