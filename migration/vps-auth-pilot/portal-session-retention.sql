-- Optional maintenance, after portal_session exists. No scheduler is activated here.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '30s';
CREATE FUNCTION nextos_portal_pilot.purge_expired_sessions()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH batch AS (
    SELECT session_hash
    FROM nextos_portal_pilot.portal_session
    WHERE expires_at <= statement_timestamp()
    ORDER BY expires_at, session_hash
    LIMIT 250
    FOR UPDATE SKIP LOCKED
  ), removed AS (
    DELETE FROM nextos_portal_pilot.portal_session s
    USING batch
    WHERE s.session_hash=batch.session_hash
      AND s.expires_at <= statement_timestamp()
    RETURNING 1
  )
  SELECT count(*)::integer FROM removed;
$$;
REVOKE ALL ON FUNCTION nextos_portal_pilot.purge_expired_sessions() FROM PUBLIC;
COMMIT;
