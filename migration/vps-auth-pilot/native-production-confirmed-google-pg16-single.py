"""Disposable PG16 QA for one signed-subject, Operations-only first login."""
from pathlib import Path
import os, re, subprocess, sys
base=Path(__file__).resolve().parent
data=os.environ.get('QA_DATA','')
if not re.fullmatch(r'/tmp/nextos-prod-activation\.[A-Za-z0-9]+/db', data):
    raise RuntimeError('QA-only PostgreSQL directory required')
def run(db,*blocks):
    sql='\n\n'.join('\n'.join(x for x in b.splitlines() if x.strip()) for b in blocks)+'\n\n'
    p=subprocess.run([sys.argv[1],'--single','-j','-D',data,db],input=sql,text=True,capture_output=True)
    if p.returncode or re.search(r'ERROR:|FATAL:|PANIC:',p.stderr): raise RuntimeError(p.stderr)
db='nextos_migration_confirmed_qa'
run('postgres',f'CREATE DATABASE {db};')
run(db,*[(base/f).read_text() for f in ['schema.sql','staff-federated-schema.sql','native-social-schema.sql']],
    'CREATE SCHEMA nextos_native;',*[(base/f).read_text() for f in ['native-operational-schema.sql','native-platform-principal.sql','native-platform-principal-activation.sql','native-production-confirmed-google.sql']])
run(db,"""
CREATE ROLE nextos_app_social_federation NOLOGIN NOINHERIT;
CREATE ROLE untrusted NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA nextos_auth TO nextos_app_social_federation,untrusted;
GRANT EXECUTE ON FUNCTION nextos_auth.issue_social_session(text,text,text,text,timestamptz) TO nextos_app_social_federation;
INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
 SELECT id,jsonb_build_object('id',id,'status','ativa','arquivado',false),true FROM (VALUES('A'),('B')) s(id);
INSERT INTO nextos_auth.identity(id,email,password_hash,enabled)
 SELECT id,id||'@example.invalid','scrypt.v1.'||repeat('1',32)||'.'||repeat('2',64),id IN ('regular','owner')
 FROM (VALUES('production'),('other'),('changed'),('expired'),('cross'),('regular'),('owner'),('rollback')) s(id);
INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled)
 SELECT id,'A',CASE WHEN id='owner' THEN 'admin' ELSE 'operations' END,enabled FROM nextos_auth.identity;
INSERT INTO nextos_auth.membership VALUES('cross','B','operations',false);
INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
 SELECT 'A',id,id||'-profile',jsonb_build_object('id',id||'-profile','empresa_id','A','user_id',id,'papel',
 CASE WHEN id='owner' THEN 'admin' ELSE 'producao' END,'status','ativo','arquivado',false,'email_normalizado',email,
 'modulos_habilitados',jsonb_build_array('roteiros'),'categorias_responsabilidade',jsonb_build_array('roteiros')) FROM nextos_auth.identity;
INSERT INTO nextos_platform.principal_grant(company_id,identity_id,google_subject,approval_ref) VALUES('A','owner','owner',gen_random_uuid());
INSERT INTO nextos_auth.federated_identity VALUES('google','https://accounts.google.com','regular','regular',true),('google','https://accounts.google.com','owner','owner',true);
INSERT INTO nextos_auth.google_production_proof_gate
 SELECT repeat('r',22)||i.id,encode(sha256(convert_to(i.id,'UTF8')),'hex'),i.id,'A',p.profile_id,i.credential_version,
  encode(sha256(convert_to(p.payload::text,'UTF8')),'hex'),encode(sha256(convert_to(c.payload::text,'UTF8')),'hex'),
  now()-interval '5 hours',now()-interval '4 hours',CASE WHEN i.id='expired' THEN now()-interval '1 minute' ELSE now()+interval '2 hours' END,NULL,NULL
 FROM nextos_auth.identity i JOIN nextos_native.operational_profile p ON p.identity_id=i.id
 JOIN nextos_native.operational_company c ON c.company_id=p.company_id WHERE i.id NOT IN ('other','regular');
UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{modulos_habilitados}','[]') WHERE identity_id='changed';
CREATE FUNCTION qa_reject_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.identity_id='rollback' THEN RAISE EXCEPTION 'forced_qa_error'; END IF; RETURN NEW; END $$;
CREATE TRIGGER qa_reject_session BEFORE INSERT ON nextos_auth.session FOR EACH ROW EXECUTE FUNCTION qa_reject_session();
""","""
DO $$ BEGIN
 IF has_function_privilege('untrusted','nextos_auth.issue_social_session(text,text,text,text,timestamptz)','EXECUTE')
  OR has_function_privilege('nextos_app_social_federation','nextos_auth.activate_confirmed_google_production(text,text,text)','EXECUTE')
  OR has_table_privilege('nextos_app_social_federation','nextos_auth.google_production_proof_gate','INSERT,SELECT,UPDATE')
 THEN RAISE EXCEPTION 'ACL widened'; END IF;
END $$;
""")
run(db,'SET SESSION AUTHORIZATION nextos_app_social_federation;',"""
DO $$ DECLARE s text; BEGIN
 FOREACH s IN ARRAY ARRAY['wrong','changed','other','expired','cross','owner'] LOOP
  IF nextos_auth.issue_social_session('google','https://accounts.google.com',s,repeat('a',64),now()+interval '8 hours')
  THEN RAISE EXCEPTION 'unapproved activation %',s; END IF;
 END LOOP;
 IF nextos_auth.issue_social_session('microsoft','https://accounts.google.com','production',repeat('a',64),now()+interval '8 hours')
 THEN RAISE EXCEPTION 'wrong provider'; END IF;
 IF NOT nextos_auth.issue_social_session('google','https://accounts.google.com','regular',repeat('d',64),now()+interval '8 hours')
 THEN RAISE EXCEPTION 'existing login broken'; END IF;
 IF NOT nextos_auth.issue_social_session('google','https://accounts.google.com','production',repeat('e',64),now()+interval '8 hours')
 OR NOT nextos_auth.issue_social_session('google','https://accounts.google.com','production',repeat('f',64),now()+interval '8 hours')
 THEN RAISE EXCEPTION 'first or recurring production login failed'; END IF;
 BEGIN
   PERFORM nextos_auth.issue_social_session('google','https://accounts.google.com','rollback',repeat('b',64),now()+interval '8 hours');
   RAISE EXCEPTION 'expected session insert error did not happen';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'forced_qa_error' THEN RAISE; END IF;
 END;
END $$;
""")
run(db,"""
DO $$ BEGIN
 IF (SELECT count(*) FROM nextos_auth.google_production_proof_gate WHERE consumed_at IS NOT NULL)<>1
 OR (SELECT count(*) FROM nextos_auth.membership WHERE enabled AND role='operations')<>2
 OR (SELECT count(*) FROM nextos_auth.federated_identity WHERE identity_id='production' AND subject='production' AND enabled)<>1
 OR EXISTS(SELECT 1 FROM nextos_auth.federated_identity WHERE identity_id='rollback')
 OR EXISTS(SELECT 1 FROM nextos_auth.identity WHERE id='rollback' AND enabled)
 OR (SELECT count(*) FROM nextos_auth.session WHERE identity_id='production')<>2
 THEN RAISE EXCEPTION 'unexpected state'; END IF;
END $$;
""")
print('PG16: first and repeated login; exact subject/provider; ACL; admin separation; expiry; cross-company; policy drift; atomic rollback passed')
