-- Isolated candidate only. Apply after native-platform-principal.sql.
-- This migration creates an empty approval gate; it does not provision users,
-- seed a grant, relax authorization, or grant any new role an EXECUTE.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{1,42}$' THEN
  RAISE EXCEPTION 'principal_activation_isolated_database_required';
 END IF;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
  WHERE p.oid IN (
   'nextos_platform.issue_google_principal_session(uuid,text,text,text,timestamptz)'::regprocedure,
   'nextos_auth.issue_social_session(text,text,text,text,timestamptz)'::regprocedure)
  AND r.rolname=current_user)<>2 THEN
  RAISE EXCEPTION 'principal_activation_migration_owner_mismatch';
 END IF;
END
$guard$;

CREATE TABLE nextos_platform.principal_activation_gate (
 grant_id uuid PRIMARY KEY REFERENCES nextos_platform.principal_grant(grant_id),
 approval_ref uuid NOT NULL UNIQUE,
 company_id text NOT NULL,
 identity_id text NOT NULL,
 profile_id text NOT NULL CHECK(profile_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 credential_version uuid NOT NULL,
 subject_sha256 text NOT NULL CHECK(subject_sha256 ~ '^[a-f0-9]{64}$'),
 profile_sha256 text NOT NULL CHECK(profile_sha256 ~ '^[a-f0-9]{64}$'),
 company_sha256 text NOT NULL CHECK(company_sha256 ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 activated_at timestamptz,
 revoked_at timestamptz,
 FOREIGN KEY(identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id),
 CHECK(expires_at>recorded_at AND expires_at<=recorded_at+interval '5 minutes'),
 CHECK(activated_at IS NULL OR (activated_at>=recorded_at AND activated_at<expires_at)),
 CHECK(activated_at IS NULL OR revoked_at IS NULL)
);
REVOKE ALL ON TABLE nextos_platform.principal_activation_gate FROM PUBLIC;

-- Owner-only function. The dedicated OIDC issuer is the only caller in the
-- runtime and supplies the exact server-configured grant and signed subject.
-- It must already hold the corresponding principal_grant row lock.
CREATE FUNCTION nextos_platform.activate_reviewed_google_principal(p_grant uuid,p_subject text)
 RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 selected nextos_platform.principal_activation_gate%ROWTYPE;
 tick timestamptz;
BEGIN
 SELECT a.* INTO selected
 FROM nextos_platform.principal_activation_gate a
 JOIN nextos_platform.principal_grant g ON g.grant_id=a.grant_id
  AND g.approval_ref=a.approval_ref AND g.identity_id=a.identity_id AND g.company_id=a.company_id
 JOIN nextos_auth.identity i ON i.id=a.identity_id
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=a.company_id
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id
 JOIN nextos_native.operational_profile p ON p.company_id=m.company_id AND p.identity_id=i.id
 WHERE g.grant_id=p_grant AND g.google_subject=p_subject AND g.granted_at<=clock_timestamp() AND g.revoked_at IS NULL
 AND a.activated_at IS NULL AND a.revoked_at IS NULL
 AND NOT i.enabled AND NOT m.enabled AND m.role='admin' AND i.credential_version=a.credential_version
 AND c.read_ready AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
 AND c.payload->'is_plataforma'='true'::jsonb
 AND p.profile_id=a.profile_id AND p.payload->>'papel'='admin' AND p.payload->>'status'='ativo'
 AND p.payload->'arquivado'='false'::jsonb AND p.payload->>'email_normalizado'=i.email
 AND jsonb_typeof(p.payload->'modulos_habilitados')='array'
 AND jsonb_typeof(p.payload->'categorias_responsabilidade')='array'
 AND a.subject_sha256=encode(sha256(convert_to(p_subject,'UTF8')),'hex')
 AND a.profile_sha256=encode(sha256(convert_to(p.payload::text,'UTF8')),'hex')
 AND a.company_sha256=encode(sha256(convert_to(c.payload::text,'UTF8')),'hex')
 FOR UPDATE OF a,i,m,c,p;
 IF NOT FOUND OR selected.recorded_at>clock_timestamp() OR selected.expires_at<=clock_timestamp() THEN RETURN false; END IF;

 -- No operator will silently enable another member, replace a prior binding
 -- (including revoked bindings), or transplant a reserved subject.
 IF EXISTS(SELECT 1 FROM nextos_auth.membership x WHERE x.identity_id=selected.identity_id AND x.company_id<>selected.company_id)
 OR EXISTS(SELECT 1 FROM nextos_auth.federated_identity f WHERE f.identity_id=selected.identity_id)
 OR EXISTS(SELECT 1 FROM nextos_auth.session s WHERE s.identity_id=selected.identity_id) THEN RETURN false; END IF;
 INSERT INTO nextos_auth.federated_identity(provider,issuer,subject,identity_id,enabled)
 VALUES('google','https://accounts.google.com',p_subject,selected.identity_id,true)
 ON CONFLICT(provider,issuer,subject) DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;

 UPDATE nextos_auth.membership SET enabled=true
 WHERE identity_id=selected.identity_id AND company_id=selected.company_id AND NOT enabled AND role='admin';
 IF NOT FOUND THEN RAISE EXCEPTION 'principal_activation_membership_changed'; END IF;
 UPDATE nextos_auth.identity SET enabled=true,password_hash=NULL
 WHERE id=selected.identity_id AND NOT enabled AND credential_version=selected.credential_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'principal_activation_identity_changed'; END IF;
 tick:=clock_timestamp();
 -- A lock wait during binding or a failed downstream statement must never
 -- leave activated authority or a detached provider binding behind.
 IF tick>=selected.expires_at THEN RAISE EXCEPTION 'principal_activation_approval_expired'; END IF;
 UPDATE nextos_platform.principal_activation_gate SET activated_at=tick WHERE grant_id=p_grant;
 RETURN true;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.activate_reviewed_google_principal(uuid,text) FROM PUBLIC;

-- Preserve the existing privileged callback SQL signature and ACL. Ordinary
-- OAuth cannot call this. Any newly activated authority, session and proof
-- are one transaction; a failed uniqueness check rolls the activation back.
CREATE OR REPLACE FUNCTION nextos_platform.issue_google_principal_session(
 p_grant uuid,p_issuer text,p_subject text,p_token_hash text,p_expires timestamptz)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 principal_id text;
 expiry timestamptz;
BEGIN
 IF p_grant IS NULL OR p_issuer IS DISTINCT FROM 'https://accounts.google.com'
 OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255
 OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$'
 OR p_expires IS NULL OR p_expires<=now() OR p_expires>now()+interval '8 hours 1 minute'
 THEN RETURN false; END IF;
 PERFORM 1 FROM nextos_platform.principal_grant g
 WHERE g.grant_id=p_grant AND g.google_subject=p_subject AND g.revoked_at IS NULL AND g.granted_at<=now()
 FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT a.identity_id INTO principal_id FROM nextos_platform.active_principal(p_grant) a WHERE a.google_subject=p_subject;
 IF NOT FOUND THEN
  IF nextos_platform.activate_reviewed_google_principal(p_grant,p_subject) IS DISTINCT FROM true THEN RETURN false; END IF;
  SELECT a.identity_id INTO principal_id FROM nextos_platform.active_principal(p_grant) a WHERE a.google_subject=p_subject;
  IF NOT FOUND THEN RAISE EXCEPTION 'principal_activation_scope_unconfirmed'; END IF;
 END IF;
 expiry:=LEAST(p_expires,clock_timestamp()+interval '15 minutes');
 IF expiry<=clock_timestamp() THEN RAISE EXCEPTION 'principal_session_expired'; END IF;
 -- Only the proof-backed issuer can reserve this session. Round-trip checks
 -- against the canonical principal predicate revalidate membership and binding.
 INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
 SELECT p_token_hash,i.id,i.credential_version,expiry FROM nextos_auth.identity i
 JOIN LATERAL nextos_platform.active_principal(p_grant) a ON a.identity_id=i.id AND a.google_subject=p_subject
 WHERE i.id=principal_id AND i.enabled FOR UPDATE OF i;
 IF NOT FOUND THEN RAISE EXCEPTION 'principal_session_unconfirmed'; END IF;
 INSERT INTO nextos_platform.google_session_proof(token_hash,grant_id,credential_version,valid_until)
 SELECT s.token_hash,p_grant,s.credential_version,expiry
 FROM nextos_auth.session s WHERE s.token_hash=p_token_hash AND s.identity_id=principal_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'principal_session_proof_unconfirmed'; END IF;
 RETURN true;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.issue_google_principal_session(uuid,text,text,text,timestamptz) FROM PUBLIC;

-- Keep even revoked platform reservations out of generic social login. This
-- enforces the bypass guard in SQL even without a configured application guard.
CREATE OR REPLACE FUNCTION nextos_auth.issue_social_session(p_provider text,p_issuer text,p_subject text,p_token_hash text,p_expires timestamptz)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,nextos_auth AS $fn$
 DECLARE inserted integer;
 BEGIN
  IF p_provider IS NULL OR p_issuer IS NULL OR p_subject IS NULL OR p_token_hash IS NULL OR p_expires IS NULL
     OR p_provider NOT IN ('google','microsoft','apple') OR p_token_hash !~ '^[a-f0-9]{64}$'
     OR p_expires<=now() OR p_expires>now()+interval '8 hours 1 minute'
     OR length(p_subject) NOT BETWEEN 1 AND 255 OR length(p_issuer) NOT BETWEEN 1 AND 255 THEN RETURN false; END IF;
  INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
   SELECT p_token_hash,i.id,i.credential_version,LEAST(p_expires,now()+interval '8 hours')
   FROM nextos_auth.federated_identity f JOIN nextos_auth.identity i ON i.id=f.identity_id
   WHERE f.provider=p_provider AND f.issuer=p_issuer AND f.subject=p_subject AND f.enabled AND i.enabled
     AND EXISTS(SELECT 1 FROM nextos_auth.membership m WHERE m.identity_id=i.id AND m.enabled)
     AND NOT EXISTS(SELECT 1 FROM nextos_platform.principal_grant g
       WHERE g.identity_id=i.id OR (p_provider='google' AND p_issuer='https://accounts.google.com' AND g.google_subject=p_subject))
   FOR UPDATE OF f,i;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  RETURN inserted=1;
 END $fn$;
REVOKE ALL ON FUNCTION nextos_auth.issue_social_session(text,text,text,text,timestamptz) FROM PUBLIC;
COMMIT;
