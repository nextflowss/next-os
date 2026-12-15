-- Additive candidate migration. No production data or grants.
BEGIN;
CREATE TABLE nextos_native.operational_finance_batch (
 company_id text NOT NULL REFERENCES nextos_native.operational_company(company_id),
 batch_id text NOT NULL CHECK(batch_id ~ '^[A-Za-z0-9_-]{8,80}$'),
 actor_id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 line_count integer NOT NULL CHECK(line_count BETWEEN 1 AND 300),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,batch_id)
);
REVOKE ALL ON nextos_native.operational_finance_batch FROM PUBLIC;
COMMIT;
