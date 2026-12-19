-- Isolated candidate, after enrollment, invitation issuer, staff approval,
-- operational, and federation schemas. Seeds nothing and grants no access.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{1,42}$' THEN
  RAISE EXCEPTION 'staged_staff_isolated_database_required';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
   WHERE p.oid='nextos_auth.redeem_google_staff_invitation(text,text,text,text,text)'::regprocedure
   AND r.rolname=current_user) THEN
  RAISE EXCEPTION 'staged_staff_migration_owner_mismatch';
 END IF;
END
$guard$;

CREATE TABLE nextos_auth.google_staff_staging_gate (
 approval_ref text PRIMARY KEY REFERENCES nextos_staff_approval.approval(approval_ref),
 identity_id text NOT NULL,
 company_id text NOT NULL,
 profile_id text NOT NULL,
 credential_version uuid NOT NULL,
 reviewed_profile_sha256 text NOT NULL CHECK (reviewed_profile_sha256 ~ '^[a-f0-9]{64}$'),
 reviewed_company_sha256 text NOT NULL CHECK (reviewed_company_sha256 ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 revoked_at timestamptz,
 CHECK (expires_at>recorded_at AND expires_at<=recorded_at+interval '35 minutes'),
 CHECK (consumed_at IS NULL OR revoked_at IS NULL),
 FOREIGN KEY (identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id)
);
ALTER TABLE nextos_auth.google_staff_invitation ADD COLUMN staging_approval_ref text UNIQUE
 REFERENCES nextos_auth.google_staff_staging_gate(approval_ref);
REVOKE ALL ON TABLE nextos_auth.google_staff_staging_gate FROM PUBLIC;

-- Private helper used through the owner of the narrow issue/redeem functions.
-- An enabled, archived, differently scoped, or changed account never qualifies.
-- Platform admins must use their separate grant and verified-subject workflow.
CREATE FUNCTION nextos_auth.lock_reviewed_staged_production(
 p_ref text,p_identity text,p_company text
) RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE ver uuid;
BEGIN
 SELECT i.credential_version INTO ver
 FROM nextos_auth.identity i
 JOIN nextos_auth.membership m ON m.identity_id=i.id
 JOIN nextos_auth.google_staff_staging_gate g ON g.identity_id=i.id AND g.company_id=m.company_id
 JOIN nextos_native.operational_profile p ON p.company_id=m.company_id AND p.identity_id=i.id
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id
 WHERE g.approval_ref=p_ref AND i.id=p_identity AND m.company_id=p_company
  AND g.consumed_at IS NULL AND g.revoked_at IS NULL
  AND NOT i.enabled AND NOT m.enabled AND m.role='operations' AND i.credential_version=g.credential_version
  AND p.profile_id=g.profile_id AND p.payload->>'papel'='producao' AND p.payload->>'status'='ativo'
  AND p.payload->'arquivado'='false'::jsonb AND p.payload->>'email_normalizado'=i.email
  AND jsonb_typeof(p.payload->'modulos_habilitados')='array'
  AND jsonb_typeof(p.payload->'categorias_responsabilidade')='array'
  AND c.read_ready AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
  AND g.reviewed_profile_sha256=encode(sha256(convert_to(p.payload::text,'UTF8')),'hex')
  AND g.reviewed_company_sha256=encode(sha256(convert_to(c.payload::text,'UTF8')),'hex')
 FOR UPDATE OF i,m,g,p,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT EXISTS (SELECT 1 FROM nextos_auth.google_staff_staging_gate x
       WHERE x.approval_ref=p_ref AND x.expires_at>clock_timestamp())
 OR EXISTS (SELECT 1 FROM nextos_auth.membership x WHERE x.identity_id=p_identity AND x.company_id<>p_company)
 OR EXISTS (SELECT 1 FROM nextos_auth.federated_identity f WHERE f.identity_id=p_identity)
 THEN RETURN NULL; END IF;
 RETURN ver;
END
$fn$;

-- This separate entry point cannot issue a legacy invitation. An operator role
-- granted only the original issuer function cannot call it.
CREATE FUNCTION nextos_auth.issue_staged_google_staff_invitation(
 p_identity text,p_company text,p_hash text,p_receipt uuid,p_ref text
) RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 ver uuid;
 tick timestamptz;
 review_expiry timestamptz;
 invitation_expiry timestamptz;
 approval_expiry_ms bigint;
 now_ms bigint;
BEGIN
 IF p_ref IS NULL OR p_ref !~ '^[A-Za-z0-9_-]{22,160}$'
 OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_receipt IS NULL
 OR p_identity IS NULL OR p_identity !~ '^[A-Za-z0-9_-]{1,120}$'
 OR p_company IS NULL OR p_company !~ '^[A-Za-z0-9_-]{1,120}$' THEN RETURN NULL; END IF;
 ver:=nextos_auth.lock_reviewed_staged_production(p_ref,p_identity,p_company);
 IF ver IS NULL THEN RETURN NULL; END IF;
 SELECT a.expires_ms INTO approval_expiry_ms FROM nextos_staff_approval.approval a
 WHERE a.approval_ref=p_ref AND a.identity_id=p_identity AND a.company_id=p_company
 AND a.claimed_at IS NULL AND a.revoked_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT g.expires_at INTO review_expiry FROM nextos_auth.google_staff_staging_gate g WHERE g.approval_ref=p_ref;
 tick:=clock_timestamp();
 now_ms:=floor(extract(epoch FROM tick)*1000)::bigint;
 IF approval_expiry_ms<=now_ms OR approval_expiry_ms>now_ms+300000 OR review_expiry<=tick
 OR EXISTS(SELECT 1 FROM nextos_auth.google_staff_invitation x WHERE x.identity_id=p_identity AND x.company_id=p_company
  AND x.expires_at>tick AND x.consumed_at IS NULL AND x.revoked_at IS NULL) THEN RETURN NULL; END IF;
 invitation_expiry:=LEAST(review_expiry,tick+interval '30 minutes');
 INSERT INTO nextos_auth.google_staff_invitation
 (token_hash,identity_id,company_id,credential_version,issued_at,expires_at,receipt_id,staging_approval_ref)
 VALUES(p_hash,p_identity,p_company,ver,tick,invitation_expiry,p_receipt,p_ref)
 ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN invitation_expiry;
END
$fn$;

CREATE FUNCTION nextos_auth.revoke_staged_google_staff_invitation(p_company text,p_receipt uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 UPDATE nextos_auth.google_staff_invitation
 SET revoked_at=clock_timestamp()
 WHERE company_id=p_company AND receipt_id=p_receipt AND staging_approval_ref IS NOT NULL
 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp();
 RETURN FOUND;
END
$fn$;

CREATE FUNCTION nextos_auth.redeem_reviewed_staged_production(
 p_hash text,p_company text,p_issuer text,p_subject text,p_email text
) RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 invite nextos_auth.google_staff_invitation%ROWTYPE;
 ver uuid;
 tick timestamptz;
BEGIN
 SELECT * INTO invite FROM nextos_auth.google_staff_invitation i
 WHERE i.token_hash=p_hash AND i.company_id=p_company AND i.receipt_id IS NOT NULL
 AND i.staging_approval_ref IS NOT NULL
 AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>clock_timestamp()
 FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 ver:=nextos_auth.lock_reviewed_staged_production(invite.staging_approval_ref,invite.identity_id,p_company);
 IF ver IS DISTINCT FROM invite.credential_version THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM nextos_auth.identity i
  WHERE i.id=invite.identity_id AND i.email=lower(btrim(p_email))) THEN RETURN false; END IF;
 -- The isolated and recipient-bound claim must have acquired this exact
 -- persisted receipt before its five-minute approval expired.
 PERFORM 1 FROM nextos_staff_approval.approval a
 WHERE a.approval_ref=invite.staging_approval_ref AND a.identity_id=invite.identity_id AND a.company_id=p_company
 AND a.receipt=invite.receipt_id AND a.claimed_at BETWEEN invite.issued_at AND invite.expires_at
 AND floor(extract(epoch FROM a.claimed_at)*1000)::bigint<a.expires_ms
 AND a.revoked_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 -- Acquire any Google subject conflict before changing account state.
 INSERT INTO nextos_auth.federated_identity(provider,issuer,subject,identity_id,enabled)
 VALUES('google',p_issuer,p_subject,invite.identity_id,true)
 ON CONFLICT(provider,issuer,subject) DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 -- If waiting on a unique-index conflict crossed expiry, abort this statement
 -- including the just-created binding instead of leaving the account half-open.
 tick:=clock_timestamp();
 IF tick>=invite.expires_at THEN RAISE EXCEPTION 'staged_staff_invitation_expired'; END IF;
 UPDATE nextos_auth.membership m SET enabled=true WHERE m.identity_id=invite.identity_id AND m.company_id=p_company
  AND NOT m.enabled AND m.role='operations';
 IF NOT FOUND THEN RAISE EXCEPTION 'staged_staff_membership_changed'; END IF;
 UPDATE nextos_auth.identity i SET enabled=true,password_hash=NULL
  WHERE i.id=invite.identity_id AND NOT i.enabled AND i.credential_version=ver;
 IF NOT FOUND THEN RAISE EXCEPTION 'staged_staff_identity_changed'; END IF;
 UPDATE nextos_auth.google_staff_staging_gate g SET consumed_at=tick
  WHERE g.approval_ref=invite.staging_approval_ref;
 UPDATE nextos_auth.google_staff_invitation i SET consumed_at=tick WHERE i.token_hash=p_hash;
 RETURN true;
END
$fn$;

REVOKE ALL ON FUNCTION nextos_auth.lock_reviewed_staged_production(text,text,text),
 nextos_auth.issue_staged_google_staff_invitation(text,text,text,uuid,text),
 nextos_auth.revoke_staged_google_staff_invitation(text,uuid),
 nextos_auth.redeem_reviewed_staged_production(text,text,text,text,text) FROM PUBLIC;

-- Preserve the original function OID, signature, and existing EXECUTE grants.
CREATE OR REPLACE FUNCTION nextos_auth.redeem_google_staff_invitation(
  p_hash text, p_company text, p_issuer text, p_subject text, p_email text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, nextos_auth AS $fn$
DECLARE
  invitation nextos_auth.google_staff_invitation%ROWTYPE;
  pending_identity text;
BEGIN
  IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$'
    OR p_company IS NULL OR length(p_company) NOT BETWEEN 1 AND 120
    OR p_issuer IS DISTINCT FROM 'https://accounts.google.com'
    OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255
    OR p_email IS NULL OR length(p_email) NOT BETWEEN 3 AND 254 THEN
    RETURN false;
  END IF;

  SELECT * INTO invitation FROM nextos_auth.google_staff_invitation
   WHERE token_hash=p_hash AND company_id=p_company
     AND consumed_at IS NULL AND revoked_at IS NULL
     AND expires_at>clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF invitation.staging_approval_ref IS NOT NULL THEN
    RETURN nextos_auth.redeem_reviewed_staged_production(p_hash,p_company,p_issuer,p_subject,p_email);
  END IF;

  SELECT i.id INTO pending_identity
    FROM nextos_auth.identity i JOIN nextos_auth.membership m ON m.identity_id=i.id
   WHERE i.id=invitation.identity_id AND m.company_id=invitation.company_id
     AND i.enabled AND m.enabled AND i.credential_version=invitation.credential_version
     AND i.email=lower(btrim(p_email))
   FOR UPDATE OF i,m;
  IF NOT FOUND OR invitation.expires_at<=clock_timestamp() THEN RETURN false; END IF;

  -- Serialize invitations for the same identity through the identity lock.
  -- Never transfer a subject, re-enable an old link, or replace an existing Google link.
  IF EXISTS (SELECT 1 FROM nextos_auth.federated_identity
    WHERE provider='google' AND identity_id=pending_identity) THEN RETURN false; END IF;
  INSERT INTO nextos_auth.federated_identity(provider,issuer,subject,identity_id,enabled)
   VALUES('google',p_issuer,p_subject,pending_identity,true)
   ON CONFLICT (provider,issuer,subject) DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE nextos_auth.google_staff_invitation SET consumed_at=clock_timestamp()
   WHERE token_hash=p_hash;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION nextos_auth.redeem_google_staff_invitation(text,text,text,text,text) FROM PUBLIC;
COMMIT;
