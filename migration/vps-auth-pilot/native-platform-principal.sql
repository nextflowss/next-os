-- Deploy-inert candidate only. Review/test after schema, federation, social
-- and operational schemas in disposable PG16. No seeds or service-role grants.
BEGIN;
CREATE SCHEMA nextos_platform;
REVOKE ALL ON SCHEMA nextos_platform FROM PUBLIC;

CREATE TABLE nextos_platform.principal_grant (
 grant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id text NOT NULL CHECK (company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 identity_id text NOT NULL CHECK (identity_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 google_subject text NOT NULL CHECK (length(google_subject) BETWEEN 1 AND 255),
 approval_ref uuid NOT NULL UNIQUE,
 granted_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 CHECK (revoked_at IS NULL OR revoked_at>=granted_at)
);
-- This candidate provisions at most one explicit platform principal, globally.
CREATE UNIQUE INDEX only_one_active_platform_principal
 ON nextos_platform.principal_grant ((true)) WHERE revoked_at IS NULL;
CREATE TABLE nextos_platform.google_session_proof (
 token_hash text PRIMARY KEY REFERENCES nextos_auth.session(token_hash) ON DELETE CASCADE,
 grant_id uuid NOT NULL REFERENCES nextos_platform.principal_grant(grant_id),
 credential_version uuid NOT NULL,
 valid_until timestamptz NOT NULL
);
REVOKE ALL ON ALL TABLES IN SCHEMA nextos_platform FROM PUBLIC;

-- Internal predicate, not a public API. Same company, active staff access,
-- exact previously bound Google subject, and the explicitly approved grant.
CREATE FUNCTION nextos_platform.active_principal(p_grant uuid)
 RETURNS TABLE(identity_id text, google_subject text)
 LANGUAGE sql STABLE SET search_path=pg_catalog,nextos_platform AS $fn$
 SELECT g.identity_id,g.google_subject
 FROM nextos_platform.principal_grant g
 JOIN nextos_auth.identity i ON i.id=g.identity_id AND i.enabled
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=g.company_id
  AND m.enabled AND m.role='admin'
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id AND c.read_ready
 JOIN nextos_native.operational_profile p ON p.company_id=m.company_id AND p.identity_id=i.id
 JOIN nextos_auth.federated_identity f ON f.identity_id=i.id
  AND f.provider='google' AND f.issuer='https://accounts.google.com'
  AND f.subject=g.google_subject AND f.enabled
 WHERE g.grant_id=p_grant AND g.revoked_at IS NULL AND g.granted_at<=now()
  AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
  AND c.payload->'is_plataforma'='true'::jsonb
  AND p.payload->>'papel'='admin' AND p.payload->>'status'='ativo'
  AND p.payload->'arquivado'='false'::jsonb
  AND p.payload->>'email_normalizado'=i.email
  AND jsonb_typeof(p.payload->'modulos_habilitados')='array'
  AND jsonb_typeof(p.payload->'categorias_responsabilidade')='array'
$fn$;

-- Only a future dedicated OIDC verifier may receive EXECUTE. It must verify
-- provider signature, issuer/audience, PKCE, nonce, browser state and expiry
-- before calling this. Never grant password, general app or bootstrap roles.
CREATE FUNCTION nextos_platform.issue_google_principal_session(
 p_grant uuid,p_issuer text,p_subject text,p_token_hash text,p_expires timestamptz)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,nextos_platform AS $fn$
 DECLARE principal_id text; subject_value text; inserted integer;
 BEGIN
  IF p_grant IS NULL OR p_issuer IS DISTINCT FROM 'https://accounts.google.com'
  OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255
  OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$'
  OR p_expires IS NULL OR p_expires<=now() OR p_expires>now()+interval '8 hours 1 minute'
  THEN RETURN false; END IF;
  SELECT a.identity_id,a.google_subject INTO principal_id,subject_value
   FROM nextos_platform.active_principal(p_grant) a;
  IF NOT FOUND OR subject_value IS DISTINCT FROM p_subject THEN RETURN false; END IF;
  IF nextos_auth.issue_social_session('google',p_issuer,p_subject,p_token_hash,p_expires) IS DISTINCT FROM true
  THEN RETURN false; END IF;
  INSERT INTO nextos_platform.google_session_proof(token_hash,grant_id,credential_version,valid_until)
  SELECT s.token_hash,p_grant,s.credential_version,LEAST(s.expires_at,now()+interval '15 minutes')
   FROM nextos_auth.session s WHERE s.token_hash=p_token_hash AND s.identity_id=principal_id;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  -- Abort the whole transaction rather than allow a session without proof.
  IF inserted<>1 THEN RAISE EXCEPTION 'principal_session_unconfirmed'; END IF;
  RETURN true;
 END $fn$;

-- Narrow proof of a privileged read context. Not a generic permission to
-- manage/update tenants. Future commands need their own same-transaction
-- authorization and audit, not a boolean check far from the mutation.
CREATE FUNCTION nextos_platform.can_read_principal_context(p_token_hash text,p_company text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,nextos_platform AS $fn$
 SELECT COALESCE(p_token_hash ~ '^[a-f0-9]{64}$',false)
 AND COALESCE(p_company ~ '^[A-Za-z0-9_-]{1,120}$',false)
 AND EXISTS(
  SELECT 1 FROM nextos_platform.google_session_proof proof
  JOIN nextos_platform.principal_grant g ON g.grant_id=proof.grant_id AND g.company_id=p_company
  JOIN nextos_auth.session s ON s.token_hash=proof.token_hash AND s.identity_id=g.identity_id
    AND s.expires_at>now() AND s.credential_version=proof.credential_version
  JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled
    AND i.credential_version=s.credential_version
  JOIN LATERAL nextos_platform.active_principal(g.grant_id) a ON a.identity_id=i.id
  WHERE proof.token_hash=p_token_hash AND proof.valid_until>now()
 )
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.active_principal(uuid),
 nextos_platform.issue_google_principal_session(uuid,text,text,text,timestamptz),
 nextos_platform.can_read_principal_context(text,text) FROM PUBLIC;

-- Authenticated Google principal must not quietly fall back to a generic
-- tenant admin session. Bind the server-configured grant UUID and exact
-- signed issuer/subject. A revoked grant is still reserved; a missing grant
-- is NULL so a misconfigured server cannot infer that this is normal staff.
CREATE FUNCTION nextos_platform.is_configured_google_principal(
 p_grant uuid,p_issuer text,p_subject text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,nextos_platform AS $fn$
 SELECT g.google_subject=p_subject FROM nextos_platform.principal_grant g
 WHERE g.grant_id=p_grant AND p_issuer='https://accounts.google.com'
  AND p_subject IS NOT NULL AND length(p_subject) BETWEEN 1 AND 255
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.is_configured_google_principal(uuid,text,text) FROM PUBLIC;
COMMIT;
