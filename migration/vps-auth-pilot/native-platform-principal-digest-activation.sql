-- Apply after native-platform-principal-activation.sql, as its existing owner.
-- No authority, grant, approval, raw OIDC subject or roles are seeded.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{1,42}$' THEN
  RAISE EXCEPTION 'principal_digest_isolated_database_required';
 END IF;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
  WHERE p.oid IN (
   'nextos_platform.issue_google_principal_session(uuid,text,text,text,timestamptz)'::regprocedure,
   'nextos_platform.activate_reviewed_google_principal(uuid,text)'::regprocedure)
  AND r.rolname=current_user)<>2 THEN
  RAISE EXCEPTION 'principal_digest_migration_owner_mismatch';
 END IF;
END
$guard$;

-- An owner stages only the independently reviewed proof hash and original
-- identifiers/ACL digests. This is not a grant and does not start the window.
CREATE TABLE nextos_platform.principal_digest_nomination (
 grant_id uuid PRIMARY KEY,
 approval_ref uuid NOT NULL UNIQUE,
 company_id text NOT NULL CHECK(company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 identity_id text NOT NULL CHECK(identity_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 profile_id text NOT NULL CHECK(profile_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 credential_version uuid NOT NULL,
 subject_sha256 text NOT NULL CHECK(subject_sha256 ~ '^[a-f0-9]{64}$'),
 profile_sha256 text NOT NULL CHECK(profile_sha256 ~ '^[a-f0-9]{64}$'),
 company_sha256 text NOT NULL CHECK(company_sha256 ~ '^[a-f0-9]{64}$'),
 staged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 armed_at timestamptz,
 expires_at timestamptz,
 consumed_at timestamptz,
 revoked_at timestamptz,
 FOREIGN KEY(identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id),
 CHECK((armed_at IS NULL AND expires_at IS NULL) OR
       (armed_at IS NOT NULL AND expires_at IS NOT NULL AND armed_at>=staged_at AND
        expires_at>armed_at AND expires_at<=armed_at+interval '5 minutes')),
 CHECK(consumed_at IS NULL OR (armed_at IS NOT NULL AND consumed_at>=armed_at AND
                               consumed_at<expires_at AND revoked_at IS NULL))
);
CREATE UNIQUE INDEX one_outstanding_principal_digest_nomination
 ON nextos_platform.principal_digest_nomination ((true)) WHERE consumed_at IS NULL AND revoked_at IS NULL;
REVOKE ALL ON TABLE nextos_platform.principal_digest_nomination FROM PUBLIC;

-- Owner only. Do not call before the titular is available and the private
-- browser path is ready. An expired window cannot silently be extended.
CREATE FUNCTION nextos_platform.arm_principal_digest_nomination(p_grant uuid,p_approval uuid)
 RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE tick timestamptz;
BEGIN
 PERFORM 1 FROM nextos_platform.principal_digest_nomination n
 JOIN nextos_auth.identity i ON i.id=n.identity_id
 JOIN nextos_auth.membership m ON m.identity_id=n.identity_id AND m.company_id=n.company_id
 JOIN nextos_native.operational_company c ON c.company_id=n.company_id
 JOIN nextos_native.operational_profile p ON p.identity_id=n.identity_id AND p.company_id=n.company_id AND p.profile_id=n.profile_id
 WHERE n.grant_id=p_grant AND n.approval_ref=p_approval AND n.armed_at IS NULL
 AND n.revoked_at IS NULL AND n.consumed_at IS NULL AND NOT i.enabled AND NOT m.enabled
 AND i.credential_version=n.credential_version AND btrim(i.email)<>''
 AND m.role='admin' AND c.read_ready AND c.payload->>'status'='ativa'
 AND c.payload->'arquivado'='false'::jsonb AND c.payload->'is_plataforma'='true'::jsonb
 AND p.payload->>'papel'='admin' AND p.payload->>'status'='ativo' AND p.payload->'arquivado'='false'::jsonb
 AND p.payload->>'email_normalizado'=i.email
 AND jsonb_typeof(p.payload->'modulos_habilitados')='array' AND jsonb_typeof(p.payload->'categorias_responsabilidade')='array'
 AND n.profile_sha256=encode(sha256(convert_to(p.payload::text,'UTF8')),'hex')
 AND n.company_sha256=encode(sha256(convert_to(c.payload::text,'UTF8')),'hex')
 AND NOT EXISTS(SELECT 1 FROM nextos_auth.membership other WHERE other.identity_id=i.id AND other.company_id<>m.company_id)
 AND NOT EXISTS(SELECT 1 FROM nextos_auth.federated_identity f WHERE f.identity_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM nextos_auth.session s WHERE s.identity_id=i.id)
 FOR UPDATE OF n,i,m,c,p;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM nextos_platform.principal_grant g WHERE g.revoked_at IS NULL)
 THEN RETURN false; END IF;
 tick:=clock_timestamp();
 UPDATE nextos_platform.principal_digest_nomination SET armed_at=tick,expires_at=tick+interval '5 minutes'
 WHERE grant_id=p_grant;
 RETURN FOUND;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.arm_principal_digest_nomination(uuid,uuid) FROM PUBLIC;

-- Owner-only helper of the existing segregated OIDC issuer. Never expose this
-- to an app role or call with unverified OIDC claims. The old activation helper
-- still validates the exact original company, identity, role and ACL payload;
-- admission also checks that the original identity e-mail is not empty.
CREATE FUNCTION nextos_platform.materialize_principal_digest_nomination(p_grant uuid,p_issuer text,p_subject text)
 RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 n nextos_platform.principal_digest_nomination%ROWTYPE;
 tick timestamptz;
BEGIN
 IF p_issuer IS DISTINCT FROM 'https://accounts.google.com' OR p_subject IS NULL
 OR length(p_subject) NOT BETWEEN 1 AND 255 THEN RETURN false; END IF;
 SELECT s.* INTO n
 FROM nextos_platform.principal_digest_nomination s
 JOIN nextos_auth.identity i ON i.id=s.identity_id
 WHERE s.grant_id=p_grant AND s.subject_sha256=encode(sha256(convert_to(p_subject,'UTF8')),'hex')
 AND s.armed_at IS NOT NULL AND s.consumed_at IS NULL AND s.revoked_at IS NULL
 AND btrim(i.email)<>''
 FOR UPDATE OF s,i;
 IF NOT FOUND THEN RETURN false; END IF;
 tick:=clock_timestamp();
 IF tick<n.armed_at OR tick>=n.expires_at THEN RETURN false; END IF;
 BEGIN
  INSERT INTO nextos_platform.principal_grant(grant_id,company_id,identity_id,google_subject,approval_ref,granted_at)
  VALUES(n.grant_id,n.company_id,n.identity_id,p_subject,n.approval_ref,transaction_timestamp())
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO nextos_platform.principal_activation_gate(grant_id,approval_ref,company_id,identity_id,profile_id,
   credential_version,subject_sha256,profile_sha256,company_sha256,recorded_at,expires_at)
  VALUES(n.grant_id,n.approval_ref,n.company_id,n.identity_id,n.profile_id,n.credential_version,n.subject_sha256,
   n.profile_sha256,n.company_sha256,n.armed_at,n.expires_at);
  IF nextos_platform.activate_reviewed_google_principal(n.grant_id,p_subject) IS DISTINCT FROM true THEN
   RAISE SQLSTATE 'PZ001' USING MESSAGE='principal_digest_review_no_longer_matches';
  END IF;
  SELECT g.activated_at INTO STRICT tick FROM nextos_platform.principal_activation_gate g WHERE g.grant_id=n.grant_id;
  UPDATE nextos_platform.principal_digest_nomination SET consumed_at=tick WHERE grant_id=n.grant_id;
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN
  RETURN false;
 END;
 RETURN true;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.materialize_principal_digest_nomination(uuid,text,text) FROM PUBLIC;

-- Exact existing issuer signature and ACL. The newly materialized grant,
-- activation, binding, session and proof commit together or not at all.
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
 IF NOT FOUND THEN
  IF nextos_platform.materialize_principal_digest_nomination(p_grant,p_issuer,p_subject) IS DISTINCT FROM true
   THEN RETURN false; END IF;
 END IF;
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

-- Preserve fail-closed behavior when neither a grant nor a nominal
-- reservation exists, without blocking unrelated tenant Google sign-ins.
CREATE OR REPLACE FUNCTION nextos_platform.is_configured_google_principal(
 p_grant uuid,p_issuer text,p_subject text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT CASE WHEN p_issuer='https://accounts.google.com'
  AND p_subject IS NOT NULL AND length(p_subject) BETWEEN 1 AND 255 THEN
  COALESCE(
   (SELECT g.google_subject=p_subject FROM nextos_platform.principal_grant g WHERE g.grant_id=p_grant),
   (SELECT n.subject_sha256=encode(sha256(convert_to(p_subject,'UTF8')),'hex')
    FROM nextos_platform.principal_digest_nomination n WHERE n.grant_id=p_grant))
 END
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.is_configured_google_principal(uuid,text,text) FROM PUBLIC;
COMMIT;
