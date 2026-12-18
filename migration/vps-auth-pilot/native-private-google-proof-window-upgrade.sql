-- Existing isolated proof stores only. No role, grant, receipt or account changes.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $migration$
DECLARE old_constraint name;
BEGIN
 IF current_database() !~ '^nextos_proof_[a-z0-9_]{1,42}$' THEN
  RAISE EXCEPTION 'dedicated_google_proof_database_required';
 END IF;
 SELECT c.conname INTO STRICT old_constraint FROM pg_constraint c
  WHERE c.conrelid='nextos_private_proof.ceremony'::regclass AND c.contype='c'
  AND pg_get_constraintdef(c.oid) LIKE '%paired_at >= created_at%paired_at < pair_expires_at%expires_at = (paired_at + %00:05:00%';
 EXECUTE format('ALTER TABLE nextos_private_proof.ceremony DROP CONSTRAINT %I',old_constraint);
 ALTER TABLE nextos_private_proof.ceremony ADD CONSTRAINT ceremony_bounded_browser_window
  CHECK(paired_at IS NULL OR (paired_at>=created_at AND paired_at<pair_expires_at
    AND expires_at-paired_at IN (interval '5 minutes',interval '15 minutes')));
END
$migration$;
CREATE OR REPLACE FUNCTION nextos_private_proof.claim_pair(p_pair text,p_bearer text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE target text; tick timestamptz;
BEGIN
 IF session_user<>'nextos_app_private_proof' OR p_pair IS NULL OR p_pair !~ '^[0-9a-f]{64}$'
  OR p_bearer IS NULL OR p_bearer !~ '^[0-9a-f]{64}$' OR p_pair=p_bearer THEN RETURN false; END IF;
 SELECT channel_ref INTO target FROM nextos_private_proof.ceremony
 WHERE pair_digest=p_pair AND bearer_digest IS NULL AND revoked_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 tick:=clock_timestamp();
 UPDATE nextos_private_proof.ceremony SET bearer_digest=p_bearer,paired_at=tick,expires_at=tick+interval '15 minutes'
 WHERE channel_ref=target AND tick>=created_at AND tick<pair_expires_at;
 RETURN FOUND;
END
$fn$;
CREATE OR REPLACE FUNCTION nextos_private_proof.start_oauth(p_state text,p_browser text,p_nonce text,p_verifier text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF session_user<>'nextos_app_private_proof' THEN RETURN false; END IF;
 -- A bounded, dedicated evidence store, not the operational OAuth table.
 PERFORM pg_advisory_xact_lock(678004217,2206011);
 DELETE FROM nextos_private_proof.oauth_state WHERE created_at<=clock_timestamp()-interval '15 minutes';
 IF (SELECT count(*) FROM nextos_private_proof.oauth_state)>=32 THEN RETURN false; END IF;
 INSERT INTO nextos_private_proof.oauth_state(state_hash,browser_hash,nonce_hash,verifier)
 VALUES(p_state,p_browser,p_nonce,p_verifier) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END
$fn$;
CREATE OR REPLACE FUNCTION nextos_private_proof.consume_oauth(p_state text,p_browser text)
 RETURNS TABLE(nonce_hash text,verifier text,created_at_ms bigint)
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 DELETE FROM nextos_private_proof.oauth_state s WHERE session_user='nextos_app_private_proof'
 AND s.state_hash=p_state AND s.browser_hash=p_browser AND s.created_at<=clock_timestamp()
 AND s.created_at>clock_timestamp()-interval '15 minutes'
 RETURNING s.nonce_hash,s.verifier,(extract(epoch FROM s.created_at)*1000)::bigint
$fn$;
COMMIT;
