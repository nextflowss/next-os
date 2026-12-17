-- Synthetic PG16 fixture. Invoke only in a fresh nextos_migration_principal_qa
-- database after the explicitly listed existing schemas and candidate DDL.
\set ON_ERROR_STOP on
BEGIN;
DO $qa$
DECLARE
 grp uuid:='00000000-0000-4000-8000-000000000001';
 proofless text:=repeat('a',64);
 approved text:=repeat('b',64);
 regular text:=repeat('c',64);
 reissued text:=repeat('d',64);
 outcome boolean;
BEGIN
 IF current_database()<>'nextos_migration_principal_qa'
   OR current_setting('server_version_num')::int NOT BETWEEN 160000 AND 169999
 THEN RAISE EXCEPTION 'disposable PG16 principal QA required'; END IF;
 IF EXISTS(SELECT 1 FROM nextos_auth.identity)
   OR EXISTS(SELECT 1 FROM nextos_native.operational_company)
   OR EXISTS(SELECT 1 FROM nextos_platform.principal_grant)
 THEN RAISE EXCEPTION 'fresh fixture only'; END IF;

 INSERT INTO nextos_auth.identity(id,email,enabled)
 VALUES ('fixture-principal','fixture-principal@example.com',true),
        ('fixture-admin','fixture-admin@example.com',true);
 INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
 VALUES ('fixture-platform','{"id":"fixture-platform","status":"ativa","arquivado":false,"is_plataforma":true}',true),
        ('fixture-other','{"id":"fixture-other","status":"ativa","arquivado":false,"is_plataforma":false}',true);
 INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled)
 VALUES ('fixture-principal','fixture-platform','admin',true),
        ('fixture-admin','fixture-platform','admin',true);
 INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
 SELECT 'fixture-platform',i.id,i.id||'-profile',
   jsonb_build_object('id',i.id||'-profile','empresa_id','fixture-platform','user_id',i.id,
    'papel','admin','status','ativo','arquivado',false,'email_normalizado',i.email,
    'modulos_habilitados',jsonb_build_array('projetos'),'categorias_responsabilidade',jsonb_build_array('edicao'))
 FROM nextos_auth.identity i WHERE i.id IN ('fixture-principal','fixture-admin');
 INSERT INTO nextos_auth.federated_identity(provider,issuer,subject,identity_id,enabled)
 VALUES ('google','https://accounts.google.com','fixture-approved-sub','fixture-principal',true),
        ('google','https://accounts.google.com','fixture-other-sub','fixture-admin',true);
 INSERT INTO nextos_platform.principal_grant(grant_id,company_id,identity_id,google_subject,approval_ref)
 VALUES (grp,'fixture-platform','fixture-principal','fixture-approved-sub','00000000-0000-4000-8000-000000000002');

 IF nextos_platform.is_configured_google_principal(grp,'https://accounts.google.com','fixture-approved-sub') IS DISTINCT FROM true
 OR nextos_platform.is_configured_google_principal(grp,'https://accounts.google.com','fixture-other-sub') IS DISTINCT FROM false
 OR nextos_platform.is_configured_google_principal('00000000-0000-4000-8000-000000000099','https://accounts.google.com','fixture-approved-sub') IS NOT NULL
 THEN RAISE EXCEPTION 'principal reservation scope failed'; END IF;

 -- A session without the privileged OIDC proof is not sufficient, even
 -- for the approved identity that also has an enabled Google binding.
 INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
 SELECT proofless,id,credential_version,now()+interval '1 hour'
 FROM nextos_auth.identity WHERE id='fixture-principal';
 IF nextos_platform.can_read_principal_context(proofless,'fixture-platform') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'proofless session accepted'; END IF;
 SELECT nextos_auth.issue_social_session('google','https://accounts.google.com','fixture-other-sub',regular,
   now()+interval '1 hour') INTO outcome;
 IF outcome IS DISTINCT FROM true OR
    nextos_platform.can_read_principal_context(regular,'fixture-platform') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'regular tenant admin accepted'; END IF;
 IF nextos_platform.issue_google_principal_session(grp,'https://accounts.google.com','fixture-other-sub',approved,
    now()+interval '1 hour') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'different bound subject accepted'; END IF;
 IF nextos_platform.issue_google_principal_session(grp,'https://accounts.google.com','fixture-approved-sub',approved,
    now()+interval '1 hour') IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'trusted principal fixture refused'; END IF;
 IF nextos_platform.can_read_principal_context(approved,'fixture-platform') IS DISTINCT FROM true
  OR nextos_platform.can_read_principal_context(approved,'fixture-other') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'principal scope failed'; END IF;

 UPDATE nextos_auth.membership SET enabled=false WHERE identity_id='fixture-principal' AND company_id='fixture-platform';
 IF nextos_platform.can_read_principal_context(approved,'fixture-platform') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'inactive membership accepted'; END IF;
 UPDATE nextos_auth.membership SET enabled=true WHERE identity_id='fixture-principal' AND company_id='fixture-platform';
 UPDATE nextos_auth.identity SET credential_version=gen_random_uuid() WHERE id='fixture-principal';
 IF nextos_platform.can_read_principal_context(approved,'fixture-platform') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'stale credential session accepted'; END IF;
 IF nextos_platform.issue_google_principal_session(grp,'https://accounts.google.com','fixture-approved-sub',reissued,
    now()+interval '1 hour') IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'new session fixture failed'; END IF;
 UPDATE nextos_platform.google_session_proof SET valid_until=now()-interval '1 second' WHERE token_hash=reissued;
 IF nextos_platform.can_read_principal_context(reissued,'fixture-platform') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'expired proof accepted'; END IF;
 UPDATE nextos_platform.google_session_proof SET valid_until=now()+interval '1 minute' WHERE token_hash=reissued;
 UPDATE nextos_platform.principal_grant SET revoked_at=now() WHERE grant_id=grp;
 IF nextos_platform.can_read_principal_context(reissued,'fixture-platform') IS DISTINCT FROM false
 OR nextos_platform.is_configured_google_principal(grp,'https://accounts.google.com','fixture-approved-sub') IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'revoked entitlement accepted or lost reservation'; END IF;
 IF EXISTS(
  SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON p.pronamespace=n.oid,
    LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
  WHERE n.nspname='nextos_platform' AND acl.grantee<>p.proowner
 ) THEN RAISE EXCEPTION 'unexpected principal function grants'; END IF;

 RAISE NOTICE 'NEXTOS_PLATFORM_PRINCIPAL_PG16_OK';
END $qa$;
ROLLBACK;
