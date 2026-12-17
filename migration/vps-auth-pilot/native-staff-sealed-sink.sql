-- Candidate only, after native-staff-approval-store.sql and
-- native-staff-invitation-issuer-schema.sql. No grants, keys or recipients seeded.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{1,42}$' THEN
  RAISE EXCEPTION 'staff_packet_isolated_database_required';
 END IF;
END
$guard$;
CREATE SCHEMA nextos_staff_packet;
REVOKE ALL ON SCHEMA nextos_staff_packet FROM PUBLIC;

-- The protected operator binds an independently verified device fingerprint to a
-- dedicated PostgreSQL login. Both OID and name must still match on access.
CREATE TABLE nextos_staff_packet.recipient_scope (
 recipient_ref text PRIMARY KEY CHECK (recipient_ref ~ '^[A-Za-z0-9_-]{43}$'),
 login_oid oid UNIQUE NOT NULL,
 login_name name UNIQUE NOT NULL CHECK (login_name::text ~ '^nextos_staff_recipient_[a-z0-9_]{1,30}$'),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE nextos_staff_packet.sealed_packet (
 receipt uuid PRIMARY KEY,
 recipient_ref text NOT NULL REFERENCES nextos_staff_packet.recipient_scope(recipient_ref),
 expires_at timestamptz NOT NULL,
 packet jsonb,
 taken_at timestamptz,
 CHECK ((packet IS NULL) = (taken_at IS NOT NULL))
);
REVOKE ALL ON ALL TABLES IN SCHEMA nextos_staff_packet FROM PUBLIC;

-- No arbitrary SQL from the packet. Bounds are checked before storage; the
-- receiver also authenticates metadata and ciphertext before accepting a code.
CREATE FUNCTION nextos_staff_packet.put_once(p_packet jsonb) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 recipient text;
 key uuid;
 deadline timestamptz;
 now_at timestamptz;
 proof nextos_staff_approval.approval%ROWTYPE;
 invitation nextos_auth.google_staff_invitation%ROWTYPE;
BEGIN
 IF session_user <> 'nextos_app_staff_packet_writer' OR p_packet IS NULL OR
    octet_length(p_packet::text)>2048 OR jsonb_typeof(p_packet) IS DISTINCT FROM 'object'
 THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_packet))<>9 OR
    EXISTS (SELECT 1 FROM jsonb_each(p_packet) AS f(name,value) WHERE jsonb_typeof(f.value)<>'string') OR
    p_packet->>'format' IS DISTINCT FROM 'nextos-staff-enrollment-sealed-v1' OR
    NOT COALESCE(p_packet->>'recipientRef' ~ '^[A-Za-z0-9_-]{43}$',false) OR
    NOT COALESCE(p_packet->>'receipt' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',false) OR
    NOT COALESCE(p_packet->>'expiresAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$',false) OR
    NOT COALESCE(p_packet->>'ephemeralSpki' ~ '^[A-Za-z0-9_-]{59}$',false) OR
    NOT COALESCE(p_packet->>'salt' ~ '^[A-Za-z0-9_-]{43}$',false) OR
    NOT COALESCE(p_packet->>'iv' ~ '^[A-Za-z0-9_-]{16}$',false) OR
    NOT COALESCE(p_packet->>'ciphertext' ~ '^[A-Za-z0-9_-]{60,219}$',false) OR
    NOT COALESCE(p_packet->>'tag' ~ '^[A-Za-z0-9_-]{22}$',false)
 THEN RETURN false; END IF;
 recipient := p_packet->>'recipientRef';
 key := (p_packet->>'receipt')::uuid;
 deadline := (p_packet->>'expiresAt')::timestamptz;
 PERFORM 1 FROM nextos_staff_packet.recipient_scope s
 JOIN pg_roles r ON r.oid=s.login_oid AND r.rolname=s.login_name
 WHERE s.recipient_ref=recipient AND s.enabled AND r.rolcanlogin
   AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
   AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid) FOR SHARE OF s;
 IF NOT FOUND THEN RETURN false; END IF;
 -- Same cross-schema lock order as staged redemption: invitation, then
 -- approval. First filter by the approval's exact scope without locking it.
 SELECT i.* INTO invitation FROM nextos_auth.google_staff_invitation i
 WHERE i.receipt_id=key AND i.consumed_at IS NULL AND i.revoked_at IS NULL
   AND EXISTS (SELECT 1 FROM nextos_staff_approval.approval a
       WHERE a.receipt=key AND a.recipient_ref=recipient AND a.identity_id=i.identity_id AND a.company_id=i.company_id
         AND a.claimed_at IS NOT NULL AND a.revoked_at IS NULL)
 FOR SHARE OF i;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT a.* INTO proof FROM nextos_staff_approval.approval a
 WHERE a.receipt=key AND a.recipient_ref=recipient
   AND a.identity_id=invitation.identity_id AND a.company_id=invitation.company_id
   AND a.claimed_at IS NOT NULL AND a.revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 now_at := clock_timestamp();
 IF invitation.expires_at<=now_at OR deadline<>date_trunc('milliseconds',invitation.expires_at)
   OR proof.expires_ms<=floor(extract(epoch FROM now_at)*1000)::bigint
 THEN RETURN false; END IF;
 INSERT INTO nextos_staff_packet.sealed_packet(receipt,recipient_ref,expires_at,packet)
 VALUES(key,recipient,deadline,p_packet) ON CONFLICT DO NOTHING;
 RETURN FOUND;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN false;
END
$fn$;

-- Receipt is not authentication. Scope is inferred only from the authenticated
-- database session. Role and access are rechecked even after waiting on locks.
CREATE FUNCTION nextos_staff_packet.take_once(p_receipt uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 recipient text;
 current_packet nextos_staff_packet.sealed_packet%ROWTYPE;
 invitation nextos_auth.google_staff_invitation%ROWTYPE;
 now_at timestamptz;
BEGIN
 IF p_receipt IS NULL THEN RETURN NULL; END IF;
 SELECT s.recipient_ref INTO recipient FROM nextos_staff_packet.recipient_scope s
 JOIN pg_roles r ON r.oid=s.login_oid AND r.rolname=s.login_name
 WHERE s.login_name=session_user AND s.enabled AND r.rolcanlogin
   AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
   AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid) FOR SHARE OF s;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT i.* INTO invitation FROM nextos_auth.google_staff_invitation i
 WHERE i.receipt_id=p_receipt AND i.consumed_at IS NULL AND i.revoked_at IS NULL
   AND EXISTS (SELECT 1 FROM nextos_staff_approval.approval a
       WHERE a.receipt=p_receipt AND a.recipient_ref=recipient AND a.identity_id=i.identity_id AND a.company_id=i.company_id
         AND a.claimed_at IS NOT NULL AND a.revoked_at IS NULL)
 FOR SHARE OF i;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM nextos_staff_approval.approval a
 WHERE a.receipt=p_receipt AND a.recipient_ref=recipient
   AND a.identity_id=invitation.identity_id AND a.company_id=invitation.company_id
   AND a.claimed_at IS NOT NULL AND a.revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT m.* INTO current_packet FROM nextos_staff_packet.sealed_packet m
 WHERE m.receipt=p_receipt AND m.recipient_ref=recipient AND m.taken_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 now_at := clock_timestamp();
 IF invitation.expires_at<=now_at OR current_packet.expires_at<=now_at THEN RETURN NULL; END IF;
 UPDATE nextos_staff_packet.sealed_packet SET packet=NULL,taken_at=now_at WHERE receipt=p_receipt;
 RETURN current_packet.packet;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_staff_packet.put_once(jsonb),nextos_staff_packet.take_once(uuid) FROM PUBLIC;
COMMIT;
