-- Candidate-only migration. Apply after staff-federated-schema.sql.
BEGIN;
CREATE TABLE nextos_auth.google_staff_invitation (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  identity_id text NOT NULL,
  company_id text NOT NULL,
  credential_version uuid NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '24 hours'),
  CHECK (consumed_at IS NULL OR revoked_at IS NULL),
  FOREIGN KEY (identity_id, company_id)
    REFERENCES nextos_auth.membership(identity_id, company_id) ON DELETE CASCADE
);
REVOKE ALL ON TABLE nextos_auth.google_staff_invitation FROM PUBLIC;

-- Only a distinct, trusted enrollment service may execute this after it verifies
-- Google OIDC proof (signature, issuer, audience, nonce, time and email_verified).
-- Matching an email is a corroborating check, never a replacement for the invitation.
CREATE FUNCTION nextos_auth.redeem_google_staff_invitation(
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
