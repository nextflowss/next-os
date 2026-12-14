-- Isolated pilot only; not a production migration. Provision separate roles before use.
BEGIN;
CREATE SCHEMA nextos_privacy;
REVOKE ALL ON SCHEMA nextos_privacy FROM PUBLIC;
CREATE TABLE nextos_privacy.auth_event (
  id uuid PRIMARY KEY,
  occurred_at timestamptz NOT NULL,
  action text NOT NULL,
  outcome text NOT NULL,
  provider text CHECK (provider IN ('google','microsoft','apple')),
  actor_ref text CHECK (actor_ref ~ '^[0-9a-f]{64}$'),
  company_ref text CHECK (company_ref ~ '^[0-9a-f]{64}$'),
  legal_hold boolean NOT NULL DEFAULT false,
  CHECK ((action='password' AND outcome IN ('ok','invalid','busy')) OR
         (action='federation' AND outcome IN ('ok','invalid')) OR
         (action='access' AND outcome IN ('allowed','denied')) OR
         (action='logout' AND outcome='ok')),
  CHECK (provider IS NULL OR action='federation'),
  CHECK ((action='access' AND outcome='allowed' AND actor_ref IS NOT NULL AND company_ref IS NOT NULL) OR
         (NOT (action='access' AND outcome='allowed') AND actor_ref IS NULL AND company_ref IS NULL))
);
CREATE INDEX auth_event_retention ON nextos_privacy.auth_event(occurred_at) WHERE NOT legal_hold;
REVOKE ALL ON TABLE nextos_privacy.auth_event FROM PUBLIC;
-- Runtime: GRANT USAGE on schema and INSERT of the seven event columns only;
-- no SELECT, UPDATE, DELETE or TRUNCATE. Separate restricted auditor and hold role.
-- No default retention period, automatic deletion or legal-evidence changes.
COMMIT;
