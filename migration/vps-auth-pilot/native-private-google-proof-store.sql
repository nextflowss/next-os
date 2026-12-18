-- Dedicated evidence-only PostgreSQL database; no grants, seeds or app data.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_proof_[a-z0-9_]{1,42}$' THEN
  RAISE EXCEPTION 'dedicated_google_proof_database_required';
 END IF;
END
$guard$;

CREATE SCHEMA nextos_private_proof;
REVOKE ALL ON SCHEMA nextos_private_proof FROM PUBLIC;
CREATE TABLE nextos_private_proof.ceremony (
 channel_ref text PRIMARY KEY CHECK(channel_ref ~ '^[A-Za-z0-9_-]{43}$'),
 review_ref text UNIQUE NOT NULL CHECK(review_ref ~ '^[A-Za-z0-9_-]{22,160}$'),
 pair_digest text UNIQUE NOT NULL CHECK(pair_digest ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 pair_expires_at timestamptz NOT NULL,
 bearer_digest text UNIQUE CHECK(bearer_digest ~ '^[0-9a-f]{64}$'),
 paired_at timestamptz,
 expires_at timestamptz,
 proven_at timestamptz,
 subject_digest text CHECK(subject_digest ~ '^[0-9a-f]{64}$'),
 revoked_at timestamptz,
 CHECK(pair_expires_at>created_at AND pair_expires_at<=created_at+interval '5 minutes'),
 CHECK((bearer_digest IS NULL)=(paired_at IS NULL) AND (paired_at IS NULL)=(expires_at IS NULL)),
 CHECK(paired_at IS NULL OR (paired_at>=created_at AND paired_at<pair_expires_at AND expires_at-paired_at IN (interval '5 minutes',interval '15 minutes'))),
 CHECK((proven_at IS NULL)=(subject_digest IS NULL)),
 CHECK(proven_at IS NULL OR (paired_at IS NOT NULL AND proven_at>=paired_at AND proven_at<expires_at))
);
REVOKE ALL ON TABLE nextos_private_proof.ceremony FROM PUBLIC;

CREATE FUNCTION nextos_private_proof.claim_pair(p_pair text,p_bearer text)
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

CREATE FUNCTION nextos_private_proof.resolve_session(p_bearer text)
 RETURNS TABLE(channel_ref text,issued_at_ms bigint,expires_at_ms bigint)
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT c.channel_ref,(extract(epoch FROM c.paired_at)*1000)::bigint,
  (extract(epoch FROM c.expires_at)*1000)::bigint
 FROM nextos_private_proof.ceremony c
 WHERE session_user='nextos_app_private_proof' AND p_bearer ~ '^[0-9a-f]{64}$'
 AND c.bearer_digest=p_bearer AND c.revoked_at IS NULL AND c.proven_at IS NULL
 AND c.paired_at<=clock_timestamp() AND c.expires_at>clock_timestamp()
$fn$;

CREATE FUNCTION nextos_private_proof.record_subject_once(p_ref text,p_digest text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE target text; tick timestamptz;
BEGIN
 IF session_user<>'nextos_app_private_proof' OR p_ref IS NULL OR p_ref !~ '^[A-Za-z0-9_-]{43}$'
  OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
 SELECT channel_ref INTO target FROM nextos_private_proof.ceremony WHERE channel_ref=p_ref
  AND paired_at IS NOT NULL AND revoked_at IS NULL AND proven_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 tick:=clock_timestamp();
 UPDATE nextos_private_proof.ceremony SET subject_digest=p_digest,proven_at=tick
  WHERE channel_ref=target AND tick>=paired_at AND tick<expires_at;
 RETURN FOUND;
END
$fn$;
CREATE TABLE nextos_private_proof.oauth_state (
 state_hash text PRIMARY KEY CHECK(state_hash ~ '^[0-9a-f]{64}$'),
 browser_hash text NOT NULL CHECK(browser_hash ~ '^[0-9a-f]{64}$'),
 nonce_hash text NOT NULL CHECK(nonce_hash ~ '^[0-9a-f]{64}$'),
 verifier text NOT NULL CHECK(verifier ~ '^[A-Za-z0-9_-]{43}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE nextos_private_proof.oauth_state FROM PUBLIC;

CREATE FUNCTION nextos_private_proof.start_oauth(p_state text,p_browser text,p_nonce text,p_verifier text)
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

CREATE FUNCTION nextos_private_proof.consume_oauth(p_state text,p_browser text)
 RETURNS TABLE(nonce_hash text,verifier text,created_at_ms bigint)
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 DELETE FROM nextos_private_proof.oauth_state s WHERE session_user='nextos_app_private_proof'
 AND s.state_hash=p_state AND s.browser_hash=p_browser AND s.created_at<=clock_timestamp()
 AND s.created_at>clock_timestamp()-interval '15 minutes'
 RETURNING s.nonce_hash,s.verifier,(extract(epoch FROM s.created_at)*1000)::bigint
$fn$;
REVOKE ALL ON FUNCTION nextos_private_proof.claim_pair(text,text),
 nextos_private_proof.resolve_session(text),nextos_private_proof.record_subject_once(text,text),
 nextos_private_proof.start_oauth(text,text,text,text),nextos_private_proof.consume_oauth(text,text) FROM PUBLIC;
COMMIT;
