-- Scheduler candidate: additive tables, no production activation or grants.
BEGIN;
CREATE TABLE nextos_native.daily_maintenance_gate (
 company_id text PRIMARY KEY REFERENCES nextos_native.operational_company(company_id),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_native.daily_maintenance_job (
 company_id text NOT NULL REFERENCES nextos_native.daily_maintenance_gate(company_id),
 business_date date NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','succeeded','blocked')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 result jsonb,
 failure_code text CHECK(failure_code IN ('MAINTENANCE_FAILED','RECEIPT_UNCONFIRMED')),
 PRIMARY KEY(company_id,business_date),
 CHECK(result IS NULL OR jsonb_typeof(result)='object'),
 CHECK((status='succeeded')=(completed_at IS NOT NULL)),
 CHECK((status='succeeded')=(result IS NOT NULL))
);
CREATE INDEX daily_maintenance_due ON nextos_native.daily_maintenance_job(next_attempt_at) WHERE status='pending';
REVOKE ALL ON nextos_native.daily_maintenance_gate,nextos_native.daily_maintenance_job FROM PUBLIC;
COMMIT;
