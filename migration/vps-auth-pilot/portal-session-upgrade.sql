-- Additive upgrade for an existing native portal schema. Run as its owner.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '30s';
-- Only SHA-256 digests of random browser session handles are stored.
CREATE TABLE nextos_portal_pilot.portal_session (
  session_hash text PRIMARY KEY CHECK (session_hash ~ '^[0-9a-f]{64}$'),
  link_hash text NOT NULL REFERENCES nextos_portal_pilot.access_link(link_hash) ON DELETE CASCADE,
  pin_version uuid NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX portal_session_expiry ON nextos_portal_pilot.portal_session(expires_at,session_hash);
COMMIT;
