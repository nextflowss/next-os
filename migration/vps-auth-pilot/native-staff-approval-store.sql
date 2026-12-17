-- Migration-only capability for protected first-access approval metadata.
-- No invitation plaintext, provider identity, possession proof, or transport is stored here.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{1,42}$' THEN
  RAISE EXCEPTION 'staff_approval_isolated_database_required';
 END IF;
END
$guard$;
CREATE SCHEMA nextos_staff_approval;
REVOKE ALL ON SCHEMA nextos_staff_approval FROM PUBLIC;
CREATE TABLE nextos_staff_approval.approval (
 approval_ref text PRIMARY KEY CHECK (approval_ref ~ '^[A-Za-z0-9_-]{22,160}$'),
 identity_id text NOT NULL CHECK (identity_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 company_id text NOT NULL CHECK (company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 recipient_ref text NOT NULL CHECK (recipient_ref ~ '^[A-Za-z0-9_-]{22,160}$'),
 expires_ms bigint NOT NULL CHECK (expires_ms BETWEEN 1 AND 9007199254740991),
 claimed_at timestamptz,
 receipt uuid UNIQUE,
 revoked_at timestamptz,
 CHECK ((claimed_at IS NULL) = (receipt IS NULL))
);
REVOKE ALL ON TABLE nextos_staff_approval.approval FROM PUBLIC;
CREATE FUNCTION nextos_staff_approval.find_verified(p_ref text,p_identity text,p_company text)
RETURNS TABLE(approval_ref text,identity_id text,company_id text,recipient_ref text,expires_ms bigint)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
AS $fn$
 WITH tick AS MATERIALIZED (SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now_ms)
 SELECT a.approval_ref,a.identity_id,a.company_id,a.recipient_ref,a.expires_ms
 FROM nextos_staff_approval.approval a CROSS JOIN tick t
 WHERE a.approval_ref=p_ref AND a.identity_id=p_identity AND a.company_id=p_company
 AND a.revoked_at IS NULL AND a.claimed_at IS NULL
 AND a.expires_ms>t.now_ms AND a.expires_ms<=t.now_ms+300000
$fn$;
CREATE FUNCTION nextos_staff_approval.claim_delivery(p_ref text,p_identity text,p_company text,p_recipient text,
 p_expires bigint,p_receipt uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp
AS $fn$
BEGIN
 IF p_receipt IS NULL THEN RETURN false; END IF;
 -- Acquire the exact row before checking the clock so a wait for a competing
 -- writer cannot turn an expired approval into a successful claim.
 PERFORM 1 FROM nextos_staff_approval.approval a
 WHERE a.approval_ref=p_ref AND a.identity_id=p_identity AND a.company_id=p_company
 AND a.recipient_ref=p_recipient AND a.expires_ms=p_expires
 AND a.revoked_at IS NULL AND a.claimed_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 WITH tick AS MATERIALIZED (SELECT clock_timestamp() AS at),
 measured AS (SELECT at,floor(extract(epoch FROM at)*1000)::bigint AS now_ms FROM tick)
 UPDATE nextos_staff_approval.approval a SET claimed_at=t.at,receipt=p_receipt FROM measured t
 WHERE a.approval_ref=p_ref AND a.expires_ms>t.now_ms AND a.expires_ms<=t.now_ms+300000;
 RETURN FOUND;
EXCEPTION WHEN unique_violation THEN
 -- A receipt from a prior claim must never acquire a second approval.
 RETURN false;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_staff_approval.find_verified(text,text,text),
 nextos_staff_approval.claim_delivery(text,text,text,text,bigint,uuid) FROM PUBLIC;
COMMIT;
