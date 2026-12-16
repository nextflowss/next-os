-- Candidate, after native-staff-enrollment-schema.sql. Default deny; no grants seeded.
BEGIN;
CREATE TABLE nextos_auth.google_invitation_issuance_scope (
 identity_id text NOT NULL,
 company_id text NOT NULL,
 enabled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(identity_id,company_id),
 FOREIGN KEY(identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id) ON DELETE CASCADE
);
ALTER TABLE nextos_auth.google_staff_invitation ADD COLUMN receipt_id uuid UNIQUE;
CREATE INDEX google_staff_invitation_open_idx ON nextos_auth.google_staff_invitation(identity_id,company_id,expires_at)
 WHERE consumed_at IS NULL AND revoked_at IS NULL;
REVOKE ALL ON TABLE nextos_auth.google_invitation_issuance_scope FROM PUBLIC;

CREATE FUNCTION nextos_auth.issue_google_staff_invitation(p_identity text,p_company text,p_hash text,p_receipt uuid)
 RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,nextos_auth AS $fn$
DECLARE
 ver uuid;
 tick timestamptz;
 expires timestamptz;
BEGIN
 IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_receipt IS NULL
 OR p_company IS NULL OR p_company !~ '^[A-Za-z0-9_-]{1,120}$'
 OR p_identity IS NULL OR p_identity !~ '^[A-Za-z0-9_-]{1,120}$' THEN RETURN NULL; END IF;
 SELECT i.credential_version INTO ver
  FROM nextos_auth.identity i
  JOIN nextos_auth.membership m ON m.identity_id=i.id
  JOIN nextos_auth.google_invitation_issuance_scope a ON a.identity_id=i.id AND a.company_id=m.company_id
  WHERE i.id=p_identity AND m.company_id=p_company AND i.enabled AND m.enabled AND a.enabled
  FOR UPDATE OF i,m,a;
 IF NOT FOUND THEN RETURN NULL; END IF;
 tick:=clock_timestamp();
 expires:=tick+interval '30 minutes';
 -- The identity lock serializes parallel issues. This read does not lock
 -- invitation rows, avoiding lock inversion with the redemption function.
 IF EXISTS(SELECT 1 FROM nextos_auth.federated_identity WHERE provider='google' AND identity_id=p_identity)
 OR EXISTS(SELECT 1 FROM nextos_auth.google_staff_invitation WHERE identity_id=p_identity AND company_id=p_company
  AND expires_at>tick AND consumed_at IS NULL AND revoked_at IS NULL) THEN RETURN NULL; END IF;
 INSERT INTO nextos_auth.google_staff_invitation(token_hash,identity_id,company_id,credential_version,issued_at,expires_at,receipt_id)
 VALUES(p_hash,p_identity,p_company,ver,tick,expires,p_receipt)
 ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN expires;
END;
$fn$;
CREATE FUNCTION nextos_auth.revoke_google_staff_invitation(p_company text,p_receipt uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,nextos_auth AS $fn$
BEGIN
 UPDATE nextos_auth.google_staff_invitation SET revoked_at=clock_timestamp()
 WHERE company_id=p_company AND receipt_id=p_receipt AND consumed_at IS NULL AND revoked_at IS NULL
   AND expires_at>clock_timestamp();
 RETURN FOUND;
END;
$fn$;
REVOKE ALL ON FUNCTION nextos_auth.issue_google_staff_invitation(text,text,text,uuid),
 nextos_auth.revoke_google_staff_invitation(text,uuid) FROM PUBLIC;
COMMIT;
