-- Additive. Order: apply after digest activation migrations. Does not configure
-- login roles, grant, activate, enroll, provision, or change the public proxy.
BEGIN;
CREATE FUNCTION nextos_platform.issue_renewal_google_principal_session(
 p_grant uuid,p_issuer text,p_subject text,p_token_hash text,p_expires timestamptz)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 principal_id text;
 expires_at timestamptz;
BEGIN
 IF p_grant IS NULL OR p_issuer IS DISTINCT FROM 'https://accounts.google.com'
 OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255
 OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_expires IS NULL
 OR p_expires<=clock_timestamp() OR p_expires>clock_timestamp()+interval '16 minutes'
 THEN RETURN false; END IF;
 -- An existing, consumed activation is required. There is deliberately no
 -- call to any activation, nomination, or re-enablement function.
 SELECT g.identity_id INTO principal_id
 FROM nextos_platform.principal_grant g
 JOIN nextos_platform.principal_digest_nomination n ON n.grant_id=g.grant_id
  AND n.approval_ref=g.approval_ref AND n.company_id=g.company_id AND n.identity_id=g.identity_id
 JOIN nextos_auth.identity i ON i.id=g.identity_id AND i.enabled
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=g.company_id AND m.enabled AND m.role='admin'
 JOIN nextos_native.operational_company c ON c.company_id=g.company_id
 JOIN nextos_native.operational_profile profile ON profile.company_id=g.company_id
  AND profile.identity_id=i.id AND profile.profile_id=n.profile_id
 JOIN nextos_auth.federated_identity f ON f.identity_id=i.id AND f.provider='google'
  AND f.issuer=p_issuer AND f.subject=p_subject AND f.enabled
 WHERE g.grant_id=p_grant AND g.google_subject=p_subject AND g.revoked_at IS NULL
 AND n.revoked_at IS NULL AND n.consumed_at>=n.armed_at AND n.consumed_at<n.expires_at
 FOR SHARE OF g,n,i,m,f,c,profile;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM nextos_platform.active_principal(p_grant) a
  WHERE a.identity_id=principal_id AND a.google_subject=p_subject)
 THEN RETURN false; END IF;
 expires_at:=LEAST(p_expires,clock_timestamp()+interval '15 minutes');
 IF expires_at<=clock_timestamp() THEN RETURN false; END IF;
 INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
 SELECT p_token_hash,i.id,i.credential_version,expires_at
 FROM nextos_auth.identity i WHERE i.id=principal_id AND i.enabled;
 IF NOT FOUND THEN RAISE EXCEPTION 'principal_renewal_session_unconfirmed'; END IF;
 INSERT INTO nextos_platform.google_session_proof(token_hash,grant_id,credential_version,valid_until)
 SELECT s.token_hash,p_grant,s.credential_version,s.expires_at
 FROM nextos_auth.session s WHERE s.token_hash=p_token_hash AND s.identity_id=principal_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'principal_renewal_proof_unconfirmed'; END IF;
 RETURN true;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.issue_renewal_google_principal_session(uuid,text,text,text,timestamptz) FROM PUBLIC;

-- Keep the reserved subject out of ordinary staff login even after revocation.
-- Missing grant is unknown, not permission to fall back to tenant login.
CREATE FUNCTION nextos_platform.is_renewal_google_principal(p_grant uuid,p_issuer text,p_subject text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT g.google_subject=p_subject FROM nextos_platform.principal_grant g
 JOIN nextos_platform.principal_digest_nomination n ON n.grant_id=g.grant_id
  AND n.approval_ref=g.approval_ref AND n.company_id=g.company_id AND n.identity_id=g.identity_id
 WHERE g.grant_id=p_grant AND p_issuer='https://accounts.google.com'
  AND p_subject IS NOT NULL AND length(p_subject) BETWEEN 1 AND 255
  AND n.consumed_at>=n.armed_at AND n.consumed_at<n.expires_at
$fn$;
REVOKE ALL ON FUNCTION nextos_platform.is_renewal_google_principal(uuid,text,text) FROM PUBLIC;
COMMIT;
