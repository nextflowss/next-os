-- Candidate only: isolated migration database, after protected staged enrollment
-- and sealed sink. Nothing is seeded and no service/role receives grants here.
BEGIN;
DO $guard$
BEGIN
 IF current_database() !~ '^nextos_migration_[a-z0-9_]{1,42}$' THEN
  RAISE EXCEPTION 'staff_approval_writer_isolated_database_required';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
  WHERE p.oid='nextos_auth.redeem_reviewed_staged_production(text,text,text,text,text)'::regprocedure
   AND r.rolname=current_user) THEN
  RAISE EXCEPTION 'staff_approval_writer_owner_mismatch';
 END IF;
END
$guard$;

-- Two independently controlled inputs. The owner/out-of-band reviewer records
-- the original staff/provider match and ACL fingerprints; the trusted OIDC
-- verifier records channel evidence only after checking the actual protocol.
-- A writer cannot create either fact. These store no e-mail, token, private key,
-- challenge response, digest of credentials, or raw provider subject.
CREATE TABLE nextos_staff_approval.recipient_operator_review (
 review_ref text PRIMARY KEY CHECK(review_ref ~ '^[A-Za-z0-9_-]{22,160}$'),
 review_version text NOT NULL CHECK(review_version ~ '^[A-Za-z0-9_-]{22,160}$'),
 company_id text NOT NULL CHECK(company_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 identity_id text NOT NULL CHECK(identity_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 profile_id text NOT NULL CHECK(profile_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 role text NOT NULL CHECK(role='producao'),
 google_issuer text NOT NULL CHECK(google_issuer='https://accounts.google.com'),
 google_audience_sha256 text NOT NULL CHECK(google_audience_sha256 ~ '^[a-f0-9]{64}$'),
 google_subject_sha256 text NOT NULL CHECK(google_subject_sha256 ~ '^[a-f0-9]{64}$'),
 credential_version uuid NOT NULL,
 profile_sha256 text NOT NULL CHECK(profile_sha256 ~ '^[a-f0-9]{64}$'),
 company_sha256 text NOT NULL CHECK(company_sha256 ~ '^[a-f0-9]{64}$'),
 recipient_ref text NOT NULL REFERENCES nextos_staff_packet.recipient_scope(recipient_ref),
 login_oid oid NOT NULL,
 login_name name NOT NULL CHECK(login_name::text ~ '^nextos_staff_recipient_[a-z0-9_]{1,30}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 UNIQUE(review_ref,review_version),
 FOREIGN KEY(identity_id,company_id) REFERENCES nextos_auth.membership(identity_id,company_id),
 CHECK(expires_at>recorded_at AND expires_at<=recorded_at+interval '35 minutes')
);

CREATE TABLE nextos_staff_approval.recipient_verified_channel (
 channel_ref text PRIMARY KEY CHECK(channel_ref ~ '^[A-Za-z0-9_-]{43}$'),
 review_ref text NOT NULL,
 review_version text NOT NULL,
 google_issuer text NOT NULL CHECK(google_issuer='https://accounts.google.com'),
 google_audience_sha256 text NOT NULL CHECK(google_audience_sha256 ~ '^[a-f0-9]{64}$'),
 google_subject_sha256 text NOT NULL CHECK(google_subject_sha256 ~ '^[a-f0-9]{64}$'),
 purpose text NOT NULL CHECK(purpose='private_recipient_enrollment'),
 authenticated_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 FOREIGN KEY(review_ref,review_version) REFERENCES nextos_staff_approval.recipient_operator_review(review_ref,review_version),
 CHECK(expires_at>authenticated_at AND expires_at<=authenticated_at+interval '5 minutes')
);

-- A unique, one-time scope attestation; no writer or reader accesses this table
-- directly. Bind the stable subject checked again at the actual Google callback.
CREATE TABLE nextos_staff_approval.recipient_attestation (
 approval_ref text PRIMARY KEY REFERENCES nextos_staff_approval.approval(approval_ref),
 review_ref text NOT NULL,
 review_version text NOT NULL,
 channel_ref text NOT NULL UNIQUE REFERENCES nextos_staff_approval.recipient_verified_channel(channel_ref),
 challenge_id uuid NOT NULL UNIQUE,
 google_subject_sha256 text NOT NULL CHECK(google_subject_sha256 ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(review_ref,review_version) REFERENCES nextos_staff_approval.recipient_operator_review(review_ref,review_version),
 CHECK(approval_ref=review_ref)
);
REVOKE ALL ON TABLE nextos_staff_approval.recipient_operator_review,
 nextos_staff_approval.recipient_verified_channel,nextos_staff_approval.recipient_attestation FROM PUBLIC;

CREATE FUNCTION nextos_staff_approval.record_device_verified_once(p jsonb)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 target nextos_staff_approval.recipient_operator_review%ROWTYPE;
 channel_scope nextos_staff_approval.recipient_verified_channel%ROWTYPE;
 expiry_ms bigint;
 now_ms bigint;
 tick timestamptz;
 recipient_oid oid;
BEGIN
 IF session_user<>'nextos_app_staff_approval_writer' OR p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object'
  OR octet_length(p::text)>4096 THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>11
 OR EXISTS(SELECT 1 FROM jsonb_each(p) f WHERE
  jsonb_typeof(f.value) IS DISTINCT FROM CASE WHEN f.key='expiresAtMs' THEN 'number' ELSE 'string' END)
 OR NOT COALESCE(p->>'approvalRef' ~ '^[A-Za-z0-9_-]{22,160}$',false)
 OR NOT COALESCE(p->>'reviewVersion' ~ '^[A-Za-z0-9_-]{22,160}$',false)
 OR NOT COALESCE(p->>'identity' ~ '^[A-Za-z0-9_-]{1,120}$',false)
 OR NOT COALESCE(p->>'company' ~ '^[A-Za-z0-9_-]{1,120}$',false)
 OR NOT COALESCE(p->>'profile' ~ '^[A-Za-z0-9_-]{1,120}$',false)
 OR p->>'role' IS DISTINCT FROM 'producao'
 OR NOT COALESCE(p->>'recipientRef' ~ '^[A-Za-z0-9_-]{43}$',false)
 OR NOT COALESCE(p->>'recipientRole' ~ '^nextos_staff_recipient_[a-z0-9_]{1,30}$',false)
 OR NOT COALESCE(p->>'channelRef' ~ '^[A-Za-z0-9_-]{43}$',false)
 OR NOT COALESCE(p->>'challengeId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',false)
 OR NOT COALESCE(p->>'expiresAtMs' ~ '^[1-9][0-9]{0,15}$',false)
 THEN RETURN false; END IF;
 expiry_ms:=(p->>'expiresAtMs')::bigint;
 IF expiry_ms>9007199254740991 THEN RETURN false; END IF;

 -- Preserve sink order: recipient scope before any review/approval row.
 -- Match role OID as well as its name; recreated/elevated roles fail closed.
 SELECT r.oid INTO recipient_oid FROM nextos_staff_packet.recipient_scope s
 JOIN pg_roles r ON r.oid=s.login_oid AND r.rolname=s.login_name
 WHERE s.recipient_ref=p->>'recipientRef' AND s.login_name::text=p->>'recipientRole' AND s.enabled
  AND r.rolcanlogin AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
  AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)
  AND NOT has_database_privilege(r.oid,current_database(),'CREATE,TEMP')
  AND has_schema_privilege(r.oid,'nextos_staff_packet','USAGE')
  AND has_function_privilege(r.oid,'nextos_staff_packet.take_once(uuid)','EXECUTE')
  AND NOT has_function_privilege(r.oid,'nextos_staff_packet.put_once(jsonb)','EXECUTE')
  AND NOT EXISTS(SELECT 1 FROM pg_namespace n
   WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
    AND (has_schema_privilege(r.oid,n.oid,'CREATE') OR
      (n.nspname NOT IN ('public','nextos_staff_packet') AND has_schema_privilege(r.oid,n.oid,'USAGE'))))
  AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='nextos_staff_packet' AND c.relkind IN ('r','p')
    AND (has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE,TRIGGER')))
 FOR UPDATE OF s;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT a.* INTO target FROM nextos_staff_approval.recipient_operator_review a
 WHERE a.review_ref=p->>'approvalRef' AND a.review_version=p->>'reviewVersion'
  AND a.identity_id=p->>'identity' AND a.company_id=p->>'company' AND a.profile_id=p->>'profile' AND a.role=p->>'role'
  AND a.recipient_ref=p->>'recipientRef' AND a.login_name::text=p->>'recipientRole' AND a.login_oid=recipient_oid
  AND a.revoked_at IS NULL FOR UPDATE OF a;
 IF NOT FOUND THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM nextos_staff_approval.approval x WHERE x.approval_ref=target.review_ref)
 OR EXISTS(SELECT 1 FROM nextos_staff_approval.recipient_operator_review x WHERE x.review_ref<>target.review_ref
  AND (x.recipient_ref=target.recipient_ref OR x.login_oid=target.login_oid OR x.login_name=target.login_name)
  AND (x.identity_id,x.company_id,x.profile_id,x.google_issuer,x.google_subject_sha256)
   IS DISTINCT FROM (target.identity_id,target.company_id,target.profile_id,target.google_issuer,target.google_subject_sha256))
 THEN RETURN false; END IF;

 SELECT s.* INTO channel_scope FROM nextos_staff_approval.recipient_verified_channel s
 WHERE s.channel_ref=p->>'channelRef' AND s.review_ref=target.review_ref AND s.review_version=target.review_version
  AND s.google_issuer=target.google_issuer AND s.google_audience_sha256=target.google_audience_sha256
  AND s.google_subject_sha256=target.google_subject_sha256 AND s.purpose='private_recipient_enrollment'
  AND s.revoked_at IS NULL FOR UPDATE OF s;
 IF NOT FOUND THEN RETURN false; END IF;

 -- Compare pre-reviewed hashes; never self-approve whatever bytes exist now.
 PERFORM 1 FROM nextos_auth.identity i
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=target.company_id
 JOIN nextos_native.operational_profile a ON a.identity_id=i.id AND a.company_id=m.company_id
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id
 WHERE i.id=target.identity_id AND NOT i.enabled AND NOT m.enabled AND m.role='operations'
  AND i.credential_version=target.credential_version AND a.profile_id=target.profile_id
  AND a.payload->>'papel'='producao' AND a.payload->>'status'='ativo' AND a.payload->'arquivado'='false'::jsonb
  AND a.payload->>'email_normalizado'=i.email
  AND jsonb_typeof(a.payload->'modulos_habilitados')='array'
  AND jsonb_typeof(a.payload->'categorias_responsabilidade')='array'
  AND c.read_ready AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
  AND target.profile_sha256=encode(sha256(convert_to(a.payload::text,'UTF8')),'hex')
  AND target.company_sha256=encode(sha256(convert_to(c.payload::text,'UTF8')),'hex')
 FOR UPDATE OF i,m,a,c;
 IF NOT FOUND THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM nextos_auth.membership m WHERE m.identity_id=target.identity_id AND m.company_id<>target.company_id)
 OR EXISTS(SELECT 1 FROM nextos_auth.federated_identity f WHERE f.identity_id=target.identity_id)
 THEN RETURN false; END IF;

 tick:=clock_timestamp();
 now_ms:=floor(extract(epoch FROM tick)*1000)::bigint;
 IF target.recorded_at>tick OR target.expires_at<=tick
 OR channel_scope.authenticated_at>tick OR channel_scope.expires_at<=tick
 OR expiry_ms<=now_ms OR expiry_ms>now_ms+300000
 OR expiry_ms>floor(extract(epoch FROM LEAST(target.expires_at,channel_scope.expires_at))*1000)::bigint
 THEN RETURN false; END IF;
 INSERT INTO nextos_staff_approval.approval(approval_ref,identity_id,company_id,recipient_ref,expires_ms)
 VALUES(target.review_ref,target.identity_id,target.company_id,target.recipient_ref,expiry_ms);
 INSERT INTO nextos_auth.google_staff_staging_gate(
  approval_ref,identity_id,company_id,profile_id,credential_version,reviewed_profile_sha256,reviewed_company_sha256,recorded_at,expires_at)
 VALUES(target.review_ref,target.identity_id,target.company_id,target.profile_id,target.credential_version,
  target.profile_sha256,target.company_sha256,tick,LEAST(target.expires_at,tick+interval '30 minutes'));
 INSERT INTO nextos_staff_approval.recipient_attestation(
  approval_ref,review_ref,review_version,channel_ref,challenge_id,google_subject_sha256,recorded_at)
 VALUES(target.review_ref,target.review_ref,target.review_version,channel_scope.channel_ref,(p->>'challengeId')::uuid,
  channel_scope.google_subject_sha256,tick);
 RETURN true;
EXCEPTION WHEN unique_violation THEN
 -- Roll back all three inserts inside this function's subtransaction.
 RETURN false;
END
$fn$;
REVOKE ALL ON FUNCTION nextos_staff_approval.record_device_verified_once(jsonb) FROM PUBLIC;

-- Harden the staged-only callback. The original enabled-user path and the
-- privileged principal path remain unchanged. Manually seeded staged reviews
-- without the independent durable attestation cannot redeem on this migration.
CREATE OR REPLACE FUNCTION nextos_auth.redeem_reviewed_staged_production(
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
 -- The existing invitation and approval are already locked; preserve the
 -- operator review through activation. The writer cannot reach staff locks
 -- for this review once the committed approval exists.
 PERFORM 1 FROM nextos_staff_approval.recipient_attestation a
 JOIN nextos_staff_approval.recipient_operator_review r ON r.review_ref=a.review_ref AND r.review_version=a.review_version
 WHERE a.approval_ref=invite.staging_approval_ref AND r.identity_id=invite.identity_id AND r.company_id=p_company
   AND r.revoked_at IS NULL AND r.expires_at>clock_timestamp() AND a.google_subject_sha256=r.google_subject_sha256
   AND a.google_subject_sha256=encode(sha256(convert_to(p_subject,'UTF8')),'hex')
 FOR SHARE OF r,a;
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


REVOKE ALL ON FUNCTION nextos_auth.redeem_reviewed_staged_production(text,text,text,text,text) FROM PUBLIC;
COMMIT;
