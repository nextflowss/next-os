-- Empty, nominal-only activation gate. Existing Google sign-in is unchanged
-- except for one preapproved Operations identity on its exact verified return.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{1,42}$' OR NOT EXISTS (
  SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE r.rolname=current_user
   AND p.oid='nextos_auth.issue_social_session(text,text,text,text,timestamptz)'::regprocedure
   AND md5(regexp_replace(p.prosrc,'[[:space:]]+','','g'))='59509b16a45d80247b74bb521b3be2c2'
 ) THEN RAISE EXCEPTION 'confirmed_production_baseline_mismatch'; END IF;
END
$guard$;
CREATE TABLE nextos_auth.google_production_proof_gate (
 proof_ref text PRIMARY KEY CHECK(proof_ref ~ '^[A-Za-z0-9_-]{22,160}$'),
 subject_sha256 text NOT NULL UNIQUE CHECK(subject_sha256 ~ '^[a-f0-9]{64}$'),
 identity_id text NOT NULL UNIQUE, company_id text NOT NULL, profile_id text NOT NULL,
 credential_version uuid NOT NULL,
 profile_sha256 text NOT NULL CHECK(profile_sha256 ~ '^[a-f0-9]{64}$'),
 company_sha256 text NOT NULL CHECK(company_sha256 ~ '^[a-f0-9]{64}$'),
 proven_at timestamptz NOT NULL, recorded_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL, consumed_at timestamptz, revoked_at timestamptz,
 FOREIGN KEY(identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id),
 CHECK(proven_at<=recorded_at AND recorded_at<proven_at+interval '24 hours'),
 CHECK(expires_at>recorded_at AND expires_at<=LEAST(proven_at+interval '24 hours',recorded_at+interval '8 hours')),
 CHECK(consumed_at IS NULL OR (consumed_at>=recorded_at AND consumed_at<expires_at AND revoked_at IS NULL))
);
REVOKE ALL ON TABLE nextos_auth.google_production_proof_gate FROM PUBLIC;

CREATE FUNCTION nextos_auth.activate_confirmed_google_production(p_provider text,p_issuer text,p_subject text)
 RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE a nextos_auth.google_production_proof_gate%ROWTYPE; tick timestamptz;
BEGIN
 IF session_user<>'nextos_app_social_federation' OR p_provider IS DISTINCT FROM 'google'
  OR p_issuer IS DISTINCT FROM 'https://accounts.google.com' OR p_subject IS NULL
  OR p_subject !~ '^[A-Za-z0-9_-]{1,255}$' THEN RETURN false; END IF;
 SELECT g.* INTO a
 FROM nextos_auth.google_production_proof_gate g
 JOIN nextos_auth.identity i ON i.id=g.identity_id
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=g.company_id
 JOIN nextos_native.operational_profile p ON p.identity_id=i.id AND p.company_id=m.company_id
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id
 WHERE g.subject_sha256=encode(sha256(convert_to(p_subject,'UTF8')),'hex')
  AND g.recorded_at<=clock_timestamp() AND g.expires_at>clock_timestamp()
  AND g.consumed_at IS NULL AND g.revoked_at IS NULL
  AND NOT i.enabled AND NOT m.enabled AND m.role='operations' AND i.credential_version=g.credential_version
  AND p.profile_id=g.profile_id AND p.payload->>'papel'='producao' AND p.payload->>'status'='ativo'
  AND p.payload->'arquivado'='false'::jsonb AND p.payload->>'email_normalizado'=i.email
  AND jsonb_typeof(p.payload->'modulos_habilitados')='array'
  AND jsonb_typeof(p.payload->'categorias_responsabilidade')='array'
  AND c.read_ready AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
  AND g.profile_sha256=encode(sha256(convert_to(p.payload::text,'UTF8')),'hex')
  AND g.company_sha256=encode(sha256(convert_to(c.payload::text,'UTF8')),'hex')
 FOR UPDATE OF g,i,m,p,c;
 IF NOT FOUND THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM nextos_platform.principal_grant x WHERE x.identity_id=a.identity_id OR x.google_subject=p_subject)
 OR EXISTS(SELECT 1 FROM nextos_auth.membership x WHERE x.identity_id=a.identity_id AND x.company_id<>a.company_id)
 OR EXISTS(SELECT 1 FROM nextos_auth.federated_identity x WHERE x.identity_id=a.identity_id)
 THEN RETURN false; END IF;
 INSERT INTO nextos_auth.federated_identity(provider,issuer,subject,identity_id,enabled)
 VALUES('google',p_issuer,p_subject,a.identity_id,true) ON CONFLICT(provider,issuer,subject) DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 tick:=clock_timestamp();
 IF tick>=a.expires_at THEN RAISE EXCEPTION 'confirmed_production_expired'; END IF;
 UPDATE nextos_auth.membership SET enabled=true WHERE identity_id=a.identity_id AND company_id=a.company_id AND role='operations' AND NOT enabled;
 IF NOT FOUND THEN RAISE EXCEPTION 'confirmed_production_membership_changed'; END IF;
 UPDATE nextos_auth.identity SET enabled=true,password_hash=NULL WHERE id=a.identity_id AND NOT enabled AND credential_version=a.credential_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'confirmed_production_identity_changed'; END IF;
 UPDATE nextos_auth.google_production_proof_gate SET consumed_at=tick WHERE proof_ref=a.proof_ref AND consumed_at IS NULL AND revoked_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'confirmed_production_gate_changed'; END IF;
 RETURN true;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_auth.activate_confirmed_google_production(text,text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION nextos_auth.issue_social_session(p_provider text,p_issuer text,p_subject text,p_token_hash text,p_expires timestamptz)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,nextos_auth AS $fn$
 DECLARE inserted integer; activated boolean;
 BEGIN
  IF p_provider IS NULL OR p_issuer IS NULL OR p_subject IS NULL OR p_token_hash IS NULL OR p_expires IS NULL
     OR p_provider NOT IN ('google','microsoft','apple') OR p_token_hash !~ '^[a-f0-9]{64}$'
     OR p_expires<=now() OR p_expires>now()+interval '8 hours 1 minute'
     OR length(p_subject) NOT BETWEEN 1 AND 255 OR length(p_issuer) NOT BETWEEN 1 AND 255 THEN RETURN false; END IF;
  activated:=nextos_auth.activate_confirmed_google_production(p_provider,p_issuer,p_subject);
  INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
   SELECT p_token_hash,i.id,i.credential_version,LEAST(p_expires,now()+interval '8 hours')
   FROM nextos_auth.federated_identity f JOIN nextos_auth.identity i ON i.id=f.identity_id
   WHERE f.provider=p_provider AND f.issuer=p_issuer AND f.subject=p_subject AND f.enabled AND i.enabled
     AND EXISTS(SELECT 1 FROM nextos_auth.membership m WHERE m.identity_id=i.id AND m.enabled)
     AND NOT EXISTS(SELECT 1 FROM nextos_platform.principal_grant g
       WHERE g.identity_id=i.id OR (p_provider='google' AND p_issuer='https://accounts.google.com' AND g.google_subject=p_subject))
   FOR UPDATE OF f,i;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  IF activated AND inserted<>1 THEN RAISE EXCEPTION 'confirmed_production_session_not_issued'; END IF;
  RETURN inserted=1;
 END $fn$;
REVOKE ALL ON FUNCTION nextos_auth.issue_social_session(text,text,text,text,timestamptz) FROM PUBLIC;
COMMIT;
