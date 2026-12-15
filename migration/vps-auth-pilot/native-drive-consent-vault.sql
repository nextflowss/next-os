BEGIN;
-- Owner-only until an explicit operational grant. Separate from flow state and timers.
CREATE TABLE nextos_drive_consent.gate (
 company_id text PRIMARY KEY CHECK(company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 credential_ref text NOT NULL UNIQUE CHECK(credential_ref ~ '^[A-Za-z0-9_-]{1,120}$'),
 google_permission_id text NOT NULL UNIQUE CHECK(google_permission_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 root_folder_id text NOT NULL UNIQUE CHECK(root_folder_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_drive_consent.pending_credential (
 company_id text PRIMARY KEY REFERENCES nextos_drive_consent.gate(company_id),
 credential_ref text NOT NULL CHECK(credential_ref ~ '^[A-Za-z0-9_-]{1,120}$'),
 actor_id text NOT NULL CHECK(actor_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 deposited_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 version smallint NOT NULL CHECK(version=1),
 nonce bytea NOT NULL CHECK(octet_length(nonce)=12),
 auth_tag bytea NOT NULL CHECK(octet_length(auth_tag)=16),
 cipher bytea NOT NULL CHECK(octet_length(cipher) BETWEEN 1 AND 10000)
);

CREATE FUNCTION nextos_drive_consent.authorized_target(p_company text, p_session text)
RETURNS TABLE(actor_id text,credential_ref text,google_permission_id text,root_folder_id text)
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path=pg_catalog,pg_temp
AS $$
 SELECT i.id,g.credential_ref,g.google_permission_id,g.root_folder_id
 FROM nextos_auth.session s JOIN nextos_auth.identity i ON i.id=s.identity_id
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=p_company
 JOIN nextos_drive_consent.gate g ON g.company_id=m.company_id
 WHERE s.token_hash=p_session AND s.expires_at>statement_timestamp()
   AND s.credential_version=i.credential_version AND i.enabled
   AND m.enabled AND m.role='admin' AND g.enabled
   AND NOT EXISTS(SELECT 1 FROM nextos_drive_consent.pending_credential p WHERE p.company_id=g.company_id);
$$;

CREATE FUNCTION nextos_drive_consent.stage_pending(p_company text,p_session text,p_actor text,p_ref text,
 p_google text,p_root text,p_nonce bytea,p_tag bytea,p_cipher bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp
AS $$
BEGIN
 -- Revoking the gate/session/membership or changing target cannot race past this insert.
 PERFORM 1
 FROM nextos_auth.session s JOIN nextos_auth.identity i ON i.id=s.identity_id
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=p_company
 JOIN nextos_drive_consent.gate g ON g.company_id=m.company_id
 WHERE s.token_hash=p_session AND i.id=p_actor AND s.expires_at>clock_timestamp()
   AND s.credential_version=i.credential_version AND i.enabled
   AND m.enabled AND m.role='admin' AND g.enabled AND g.credential_ref=p_ref
   AND g.google_permission_id=p_google AND g.root_folder_id=p_root
 FOR SHARE OF s,i,m,g;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO nextos_drive_consent.pending_credential(company_id,credential_ref,actor_id,version,nonce,auth_tag,cipher)
 VALUES(p_company,p_ref,p_actor,1,p_nonce,p_tag,p_cipher)
 ON CONFLICT(company_id) DO NOTHING;
 RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION nextos_drive_consent.authorized_target(text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION nextos_drive_consent.stage_pending(text,text,text,text,text,text,bytea,bytea,bytea) FROM PUBLIC;
COMMIT;
