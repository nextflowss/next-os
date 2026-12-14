-- Isolated staff QA database only. Run after privacy-schema.sql.
BEGIN;
CREATE TABLE nextos_privacy.staff_global_attempt (
  singleton boolean PRIMARY KEY CHECK(singleton),
  window_start timestamptz NOT NULL,
  attempted smallint NOT NULL CHECK(attempted BETWEEN 1 AND 60)
);
CREATE TABLE nextos_privacy.staff_account_attempt (
  account_ref text PRIMARY KEY CHECK(account_ref ~ '^[a-f0-9]{64}$'),
  window_start timestamptz NOT NULL,
  attempted smallint NOT NULL CHECK(attempted BETWEEN 1 AND 5)
);
CREATE INDEX staff_account_attempt_window ON nextos_privacy.staff_account_attempt(window_start);
REVOKE ALL ON nextos_privacy.staff_global_attempt,nextos_privacy.staff_account_attempt FROM PUBLIC;
-- Dedicated limiter role: SELECT, INSERT, UPDATE only on these two tables.
-- Separate retention review/cleanup role; no arbitrary DELETE from application.
COMMIT;
