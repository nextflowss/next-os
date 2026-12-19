-- Run only against a fresh, synthetic nextos_migration_principal_activation_qa on PG16.
BEGIN;
DO $qa$
DECLARE
 grant_id_param uuid:=gen_random_uuid();
 approval uuid:=gen_random_uuid();
 actor_version uuid;
 ordinary text:=repeat('a',64);
 privileged text:=repeat('c',64);
 audit_time timestamptz;
 revocation_time timestamptz;
BEGIN
 IF current_database()<>'nextos_migration_principal_activation_qa'
  OR current_setting('server_version_num')::int NOT BETWEEN 160000 AND 169999
  OR EXISTS(SELECT 1 FROM nextos_auth.identity)
 THEN RAISE EXCEPTION 'disposable PG16 principal activation QA required'; END IF;
 INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES
 ('fixture-platform-actor','fixture-actor@example.invalid','scrypt.v1.'||repeat('1',32)||'.'||repeat('2',64),false),
 ('fixture-normal','fixture-normal@example.invalid',NULL,true),
 ('fixture-conflicting','fixture-conflicting@example.invalid',NULL,true);
 INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
 VALUES ('fixture-platform','{"id":"fixture-platform","status":"ativa","arquivado":false,"is_plataforma":true}',true),
        ('fixture-external','{"id":"fixture-external","status":"ativa","arquivado":false,"is_plataforma":false}',true);
 INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) VALUES
 ('fixture-platform-actor','fixture-platform','admin',false),
 ('fixture-normal','fixture-platform','operations',true),
 ('fixture-conflicting','fixture-external','operations',true);
 INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
 SELECT 'fixture-platform',i.id,'fixture-profile',jsonb_build_object(
  'id','fixture-profile','empresa_id','fixture-platform','user_id',i.id,'papel','admin',
  'status','ativo','arquivado',false,'email_normalizado',i.email,
  'modulos_habilitados',jsonb_build_array('projetos'),
  'categorias_responsabilidade',jsonb_build_array('edicao'))
 FROM nextos_auth.identity i WHERE i.id='fixture-platform-actor';
 INSERT INTO nextos_auth.federated_identity(provider,issuer,subject,identity_id,enabled)
 VALUES ('google','https://accounts.google.com','normal-subject','fixture-normal',true);

 IF NOT nextos_auth.issue_social_session('google','https://accounts.google.com','normal-subject',ordinary,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'normal tenant login regressed'; END IF;
 IF nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'issuer accepted an absent reservation'; END IF;

 INSERT INTO nextos_platform.principal_grant(grant_id,company_id,identity_id,google_subject,approval_ref)
 VALUES (grant_id_param,'fixture-platform','fixture-platform-actor','approved-subject',approval);
 IF nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'issuer accepted an absent approval gate'; END IF;
 INSERT INTO nextos_platform.principal_activation_gate(grant_id,approval_ref,company_id,identity_id,profile_id,
  credential_version,subject_sha256,profile_sha256,company_sha256,expires_at)
 SELECT grant_id_param,approval,'fixture-platform',i.id,p.profile_id,i.credential_version,
  encode(sha256(convert_to('approved-subject','UTF8')),'hex'),
  encode(sha256(convert_to(p.payload::text,'UTF8')),'hex'),
  encode(sha256(convert_to(c.payload::text,'UTF8')),'hex'),clock_timestamp()+interval '4 minutes'
 FROM nextos_auth.identity i JOIN nextos_native.operational_profile p ON p.identity_id=i.id
 JOIN nextos_native.operational_company c ON c.company_id=p.company_id WHERE i.id='fixture-platform-actor';
 SELECT i.credential_version INTO actor_version FROM nextos_auth.identity i WHERE i.id='fixture-platform-actor';

 IF nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','other-subject',privileged,now()+interval '1 hour')
 OR nextos_platform.issue_google_principal_session(grant_id_param,'https://example.invalid','approved-subject',privileged,now()+interval '1 hour')
 OR nextos_platform.issue_google_principal_session(gen_random_uuid(),'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'wrong grant, issuer, or subject was accepted'; END IF;

 UPDATE nextos_platform.principal_activation_gate SET revoked_at=clock_timestamp() WHERE grant_id=grant_id_param;
 IF nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'revoked activation gate accepted'; END IF;
 UPDATE nextos_platform.principal_activation_gate SET revoked_at=NULL,recorded_at=clock_timestamp()-interval '10 minutes',
  expires_at=clock_timestamp()-interval '6 minutes' WHERE grant_id=grant_id_param;
 IF nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'expired activation gate accepted'; END IF;
 UPDATE nextos_platform.principal_activation_gate SET recorded_at=clock_timestamp(),expires_at=clock_timestamp()+interval '4 minutes'
 WHERE grant_id=grant_id_param;

 INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) VALUES ('fixture-platform-actor','fixture-external','operations',false);
 IF nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'multi-tenant staged principal accepted'; END IF;
 DELETE FROM nextos_auth.membership WHERE identity_id='fixture-platform-actor' AND company_id='fixture-external';
 UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{modulos_habilitados}','["financeiro"]') WHERE profile_id='fixture-profile';
 IF nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'unreviewed ACL accepted'; END IF;
 UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{modulos_habilitados}','["projetos"]') WHERE profile_id='fixture-profile';

 INSERT INTO nextos_auth.federated_identity(provider,issuer,subject,identity_id,enabled)
 VALUES ('google','https://accounts.google.com','approved-subject','fixture-conflicting',true);
 IF nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 OR nextos_auth.issue_social_session('google','https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'subject conflict or ordinary principal bypass'; END IF;
 DELETE FROM nextos_auth.federated_identity WHERE identity_id='fixture-conflicting';

 -- Fails only after the activation helper has made its writes: token already
 -- belongs to the ordinary user. The statement must roll everything back.
 BEGIN
  IF NOT nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',ordinary,now()+interval '1 hour')
  THEN RAISE EXCEPTION 'expected a simulated session insert conflict'; END IF;
  RAISE EXCEPTION 'expected a unique session hash constraint';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM nextos_auth.identity WHERE id='fixture-platform-actor' AND enabled)
 OR EXISTS(SELECT 1 FROM nextos_auth.membership WHERE identity_id='fixture-platform-actor' AND enabled)
 OR EXISTS(SELECT 1 FROM nextos_auth.federated_identity WHERE identity_id='fixture-platform-actor')
 OR EXISTS(SELECT 1 FROM nextos_platform.principal_activation_gate WHERE grant_id=grant_id_param AND activated_at IS NOT NULL)
 THEN RAISE EXCEPTION 'partial activation escaped rollback'; END IF;

 IF NOT nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')
 THEN RAISE EXCEPTION 'approved principal issuance denied'; END IF;
 IF NOT nextos_platform.can_read_principal_context(privileged,'fixture-platform')
 OR nextos_platform.can_read_principal_context(privileged,'fixture-external')
 OR NOT EXISTS(SELECT 1 FROM nextos_auth.identity WHERE id='fixture-platform-actor' AND enabled
      AND password_hash IS NULL AND credential_version<>actor_version)
 OR NOT EXISTS(SELECT 1 FROM nextos_auth.membership WHERE identity_id='fixture-platform-actor'
      AND company_id='fixture-platform' AND role='admin' AND enabled)
 OR NOT EXISTS(SELECT 1 FROM nextos_auth.session WHERE token_hash=privileged AND expires_at<=clock_timestamp()+interval '15 minutes')
 THEN RAISE EXCEPTION 'approved principal failed protected activation'; END IF;
 SELECT activated_at INTO audit_time FROM nextos_platform.principal_activation_gate WHERE grant_id=grant_id_param;
 IF audit_time IS NULL OR nextos_auth.issue_social_session('google','https://accounts.google.com','approved-subject',repeat('d',64),now()+interval '1 hour')
 OR NOT nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('e',64),now()+interval '1 hour')
 OR audit_time IS DISTINCT FROM (SELECT activated_at FROM nextos_platform.principal_activation_gate WHERE grant_id=grant_id_param)
 THEN RAISE EXCEPTION 'activation repeated or principal downgrade accepted'; END IF;
 UPDATE nextos_auth.membership SET enabled=false WHERE identity_id='fixture-platform-actor' AND company_id='fixture-platform';
 IF nextos_platform.can_read_principal_context(privileged,'fixture-platform')
 OR nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('f',64),now()+interval '1 hour')
 THEN RAISE EXCEPTION 'used activation revived a disabled membership'; END IF;
 UPDATE nextos_auth.membership SET enabled=true WHERE identity_id='fixture-platform-actor' AND company_id='fixture-platform';
 revocation_time:=clock_timestamp();
 UPDATE nextos_platform.principal_grant SET revoked_at=revocation_time WHERE grant_id=grant_id_param;
 IF nextos_platform.can_read_principal_context(privileged,'fixture-platform')
 OR nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('f',64),now()+interval '1 hour')
 OR nextos_auth.issue_social_session('google','https://accounts.google.com','approved-subject',repeat('f',64),now()+interval '1 hour')
 THEN RAISE EXCEPTION 'revoked reservation gave access'; END IF;
END
$qa$;
ROLLBACK;
