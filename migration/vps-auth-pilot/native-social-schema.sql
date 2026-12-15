-- Ephemeral OAuth correlation. Never persist upstream access/refresh/ID tokens.
BEGIN;
CREATE TABLE nextos_auth.social_flow (
 state_hash text PRIMARY KEY CHECK(state_hash ~ '^[a-f0-9]{64}$'),
 provider text NOT NULL CHECK(provider IN ('google','microsoft','apple')),
 browser_hash text NOT NULL CHECK(browser_hash ~ '^[a-f0-9]{64}$'),
 nonce_hash text NOT NULL CHECK(nonce_hash ~ '^[a-f0-9]{64}$'),
 verifier text NOT NULL CHECK(verifier ~ '^[A-Za-z0-9_-]{43}$'),
 previous_session_hash text CHECK(previous_session_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
 CHECK(expires_at>created_at)
);
CREATE INDEX social_flow_expiry ON nextos_auth.social_flow(expires_at);
CREATE TABLE nextos_auth.social_start_limit (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 window_start timestamptz NOT NULL,
 started integer NOT NULL CHECK(started BETWEEN 1 AND 60)
);
REVOKE ALL ON nextos_auth.social_flow,nextos_auth.social_start_limit FROM PUBLIC;
-- The federation runtime needs only EXECUTE, not UPDATE on identities/bindings.
CREATE FUNCTION nextos_auth.issue_social_session(p_provider text,p_issuer text,p_subject text,p_token_hash text,p_expires timestamptz)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,nextos_auth AS $
 DECLARE inserted integer;
 BEGIN
  IF p_provider NOT IN ('google','microsoft','apple') OR p_token_hash !~ '^[a-f0-9]{64}
-- Only the OAuth state capability may create/consume these records.
-- Production must schedule expiry deletion even when no further login occurs.
COMMIT;
 OR p_expires<=now() OR p_expires>now()+interval '8 hours 1 minute'
     OR length(p_subject) NOT BETWEEN 1 AND 255 OR length(p_issuer) NOT BETWEEN 1 AND 255 THEN RETURN false; END IF;
  INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
   SELECT p_token_hash,i.id,i.credential_version,LEAST(p_expires,now()+interval '8 hours')
   FROM nextos_auth.federated_identity f JOIN nextos_auth.identity i ON i.id=f.identity_id
   WHERE f.provider=p_provider AND f.issuer=p_issuer AND f.subject=p_subject AND f.enabled AND i.enabled
     AND EXISTS(SELECT 1 FROM nextos_auth.membership m WHERE m.identity_id=i.id AND m.enabled)
   FOR UPDATE OF f,i;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  RETURN inserted=1;
 END $;
REVOKE ALL ON FUNCTION nextos_auth.issue_social_session(text,text,text,text,timestamptz) FROM PUBLIC;
-- Only the OAuth state capability may create/consume these records.
-- Production must schedule expiry deletion even when no further login occurs.
COMMIT;
