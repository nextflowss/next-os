-- Opt-in only in a separate proof database. No grants, secrets, seed or app data.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_proof_nominal_[a-z0-9_]{1,34}$'
 OR NOT EXISTS (
  SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
  WHERE p.oid='nextos_private_proof.record_subject_once(text,text)'::regprocedure AND r.rolname=current_user
 ) THEN RAISE EXCEPTION 'isolated_nominal_proof_database_required'; END IF;
END
$guard$;
ALTER TABLE nextos_private_proof.ceremony
 ADD COLUMN nominal_review boolean NOT NULL DEFAULT false,
 ADD COLUMN nominal_address_matched boolean,
 ADD CONSTRAINT nominal_proof_binding CHECK (
  (NOT nominal_review OR review_ref ~ '^[A-Za-z0-9_-]{43}$')
  AND (nominal_address_matched IS NULL OR (nominal_review AND nominal_address_matched IS TRUE AND proven_at IS NOT NULL))
  AND (NOT nominal_review OR proven_at IS NULL OR nominal_address_matched IS TRUE)
 );
CREATE FUNCTION nextos_private_proof.resolve_nominal_review(p_channel text)
 RETURNS TABLE(review_ref text) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT c.review_ref FROM nextos_private_proof.ceremony c
 WHERE session_user='nextos_app_private_proof' AND p_channel ~ '^[A-Za-z0-9_-]{43}$'
 AND c.channel_ref=p_channel AND c.nominal_review AND c.revoked_at IS NULL AND c.proven_at IS NULL
 AND c.paired_at<=clock_timestamp() AND c.expires_at>clock_timestamp()
$fn$;
CREATE FUNCTION nextos_private_proof.record_nominal_subject_once(p_channel text,p_review text,p_digest text,p_matched boolean)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE tick timestamptz; target text;
BEGIN
 IF session_user<>'nextos_app_private_proof' OR p_matched IS DISTINCT FROM true
 OR p_channel IS NULL OR p_channel !~ '^[A-Za-z0-9_-]{43}$'
 OR p_review IS NULL OR p_review !~ '^[A-Za-z0-9_-]{43}$'
 OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 SELECT channel_ref INTO target FROM nextos_private_proof.ceremony WHERE channel_ref=p_channel
  AND review_ref=p_review AND nominal_review AND paired_at IS NOT NULL
  AND revoked_at IS NULL AND proven_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 tick:=clock_timestamp();
 UPDATE nextos_private_proof.ceremony SET subject_digest=p_digest,proven_at=tick,nominal_address_matched=true
 WHERE channel_ref=target AND tick>=paired_at AND tick<expires_at;
 RETURN FOUND;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_private_proof.resolve_nominal_review(text),
 nextos_private_proof.record_nominal_subject_once(text,text,text,boolean) FROM PUBLIC;
COMMIT;
