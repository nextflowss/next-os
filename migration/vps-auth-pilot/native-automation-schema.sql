-- Additive candidate automation gates and minimal durable command receipts.
BEGIN;
CREATE TABLE nextos_native.operational_automation_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 contract_schedule_ready boolean NOT NULL DEFAULT false,
 recurrence_ready boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.operational_automation_command (
 company_id text NOT NULL REFERENCES nextos_native.operational_company(company_id),
 kind text NOT NULL CHECK(kind IN ('contract_schedule','task_recurrence')),
 command_id text NOT NULL CHECK(command_id ~ '^[A-Za-z0-9_-]{8,60}$'),
 actor_id text NOT NULL,
 source_id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 created_ids jsonb NOT NULL CHECK(jsonb_typeof(created_ids)='array' AND jsonb_array_length(created_ids)<=120),
 event_count integer NOT NULL CHECK(event_count BETWEEN 0 AND 240),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,kind,command_id)
);
REVOKE ALL ON nextos_native.operational_automation_gate,nextos_native.operational_automation_command FROM PUBLIC;
COMMIT;
