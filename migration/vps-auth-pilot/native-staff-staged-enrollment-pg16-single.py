"""QA only: pass the PG16 binary and QA_DATA for a fresh throwaway cluster."""
from pathlib import Path
import os, re, subprocess, sys
p=Path(__file__).resolve().parent
if not re.fullmatch(r'/tmp/nextos-stage-single\.[A-Za-z0-9]+/db',os.getenv('QA_DATA','')):
 raise RuntimeError('A fresh QA-only PostgreSQL data directory is required')
db='nextos_migration_staged_staff_qa'
def run(target, statements):
 inp='\n\n'.join('\n'.join(x for x in sql.splitlines() if x.strip()) for sql in statements)+'\n\n'
 r=subprocess.run([sys.argv[1],'--single','-j','-D',os.environ['QA_DATA'],target],input=inp,text=True,capture_output=True)
 if r.returncode or re.search(r'ERROR:|FATAL:|PANIC:',r.stderr):
  raise RuntimeError(r.stderr)
 return r.stdout
run('postgres',[f'CREATE DATABASE {db};'])
sql=[(p/f).read_text() for f in ('schema.sql','staff-federated-schema.sql','native-social-schema.sql','native-staff-enrollment-schema.sql',
 'native-staff-invitation-issuer-schema.sql','native-operational-schema.sql','native-staff-approval-store.sql','native-staff-staged-enrollment.sql')]
sql.insert(5,"CREATE SCHEMA nextos_native; REVOKE ALL ON SCHEMA nextos_native FROM PUBLIC;")
sql+=[r"""
DO $qa$
DECLARE
 t record;
 key text;
 receipt uuid;
 scope text;
 r text;
 ok boolean;
 limit_ms bigint;
 issued timestamptz;
BEGIN
 IF current_setting('server_version_num')::integer NOT BETWEEN 160000 AND 169999 THEN RAISE EXCEPTION 'not pg16'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='nextos_auth.identity'::regclass AND attname='password_hash' AND NOT attnotnull)
 THEN RAISE EXCEPTION 'password hash must allow null'; END IF;

 INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
 VALUES ('A','{"id":"A","status":"ativa","arquivado":false}',true),('B','{"id":"B","status":"ativa","arquivado":false}',true);
 INSERT INTO nextos_auth.identity(id,email,enabled) VALUES('legacy','legacy@example.invalid',true);
 INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) VALUES('legacy','B','operations',true);
 INSERT INTO nextos_auth.google_staff_invitation(token_hash,identity_id,company_id,credential_version,expires_at)
 SELECT repeat('a',64),id,'B',credential_version,clock_timestamp()+ interval '15 minutes' FROM nextos_auth.identity WHERE id='legacy';
 IF nextos_auth.redeem_google_staff_invitation(repeat('a',64),'B','https://accounts.google.com','legacy-sub','legacy@example.invalid') IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'legacy flow regressed'; END IF;

 FOR t IN SELECT * FROM (VALUES('good',true),('admin',true),('no-gate',false),('revoked',true),('acl',true),('extra',true),
  ('collision',true),('rejected',true),('rotated',true),('wrong-receipt',true),('expired',true),('invite-revoked',true)) v(id,has_gate)
 LOOP
  scope:=repeat('g',24)||t.id;
  r:=repeat('r',24)||t.id;
  key:=encode(sha256(convert_to(t.id,'UTF8')),'hex');
  receipt:=gen_random_uuid();
  limit_ms:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint+180000;
  INSERT INTO nextos_auth.identity(id,email,password_hash)
   VALUES(t.id,t.id||'@example.invalid','scrypt.v1.'||repeat('1',32)||'.'||repeat('2',64));
  INSERT INTO nextos_auth.membership(identity_id,company_id,role)
   VALUES(t.id,'A',CASE WHEN t.id='admin' THEN 'admin' ELSE 'operations' END);
  INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
  VALUES('A',t.id,'profile-'||t.id,jsonb_build_object('id','profile-'||t.id,'empresa_id','A','user_id',t.id,
   'papel',CASE WHEN t.id='admin' THEN 'admin' ELSE 'producao' END,'status','ativo','arquivado',false,
   'email_normalizado',t.id||'@example.invalid','modulos_habilitados',jsonb_build_array('roteiros'),
   'categorias_responsabilidade',jsonb_build_array('roteiros')));
  INSERT INTO nextos_staff_approval.approval(approval_ref,identity_id,company_id,recipient_ref,expires_ms)
   VALUES(scope,t.id,'A',r,limit_ms);
  IF t.has_gate THEN
   INSERT INTO nextos_auth.google_staff_staging_gate(approval_ref,identity_id,company_id,profile_id,credential_version,
    reviewed_profile_sha256,reviewed_company_sha256,expires_at)
   SELECT scope,i.id,'A',p.profile_id,i.credential_version,encode(sha256(convert_to(p.payload::text,'UTF8')),'hex'),
   encode(sha256(convert_to(c.payload::text,'UTF8')),'hex'),clock_timestamp()+interval '25 minutes'
   FROM nextos_auth.identity i JOIN nextos_native.operational_profile p ON p.identity_id=i.id
   JOIN nextos_native.operational_company c ON c.company_id=p.company_id WHERE i.id=t.id;
  END IF;
  IF nextos_auth.issue_staged_google_staff_invitation(t.id,'B',key,receipt,scope) IS NOT NULL THEN RAISE EXCEPTION 'cross-company issue'; END IF;
  issued:=nextos_auth.issue_staged_google_staff_invitation(t.id,'A',key,receipt,scope);
  IF t.id IN ('admin','no-gate') THEN
   IF issued IS NOT NULL THEN RAISE EXCEPTION 'denied candidate was issued a token'; END IF;
   CONTINUE;
  END IF;
  IF issued IS NULL OR nextos_auth.issue_staged_google_staff_invitation(t.id,'A',key,receipt,scope) IS NOT NULL
   THEN RAISE EXCEPTION 'bad one-use issuance'; END IF;
  IF nextos_auth.redeem_google_staff_invitation(key,'A','https://accounts.google.com',t.id||'-sub',t.id||'@example.invalid')
   THEN RAISE EXCEPTION 'allowed before receipt claim'; END IF;
  IF nextos_staff_approval.claim_delivery(scope,t.id,'A',r,limit_ms,CASE WHEN t.id='wrong-receipt' THEN gen_random_uuid() ELSE receipt END)
   IS DISTINCT FROM true THEN RAISE EXCEPTION 'invalid QA claim'; END IF;
  CASE t.id
   WHEN 'invite-revoked' THEN
    IF nextos_auth.revoke_staged_google_staff_invitation('B',receipt)
     OR NOT nextos_auth.revoke_staged_google_staff_invitation('A',receipt)
    THEN RAISE EXCEPTION 'invalid staged revocation scope'; END IF;
   WHEN 'revoked' THEN UPDATE nextos_staff_approval.approval SET revoked_at=clock_timestamp() WHERE approval_ref=scope;
   WHEN 'acl' THEN UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{papel}','"admin"') WHERE identity_id=t.id;
   WHEN 'extra' THEN INSERT INTO nextos_auth.membership(identity_id,company_id,role) VALUES(t.id,'B','operations');
   WHEN 'rotated' THEN UPDATE nextos_auth.identity SET credential_version=gen_random_uuid() WHERE id=t.id;
   WHEN 'expired' THEN UPDATE nextos_auth.google_staff_invitation SET issued_at=clock_timestamp()-interval '1 hour',
    expires_at=clock_timestamp()-interval '1 minute' WHERE token_hash=key;
   WHEN 'rejected' THEN ALTER TABLE nextos_auth.membership
    ADD CONSTRAINT qa_fail_activation CHECK(identity_id<>'rejected' OR NOT enabled);
   ELSE NULL;
  END CASE;
  IF nextos_auth.redeem_google_staff_invitation(key,'A','https://accounts.google.com','unexpected','wrong@example.invalid')
   THEN RAISE EXCEPTION 'wrong email accepted'; END IF;
  BEGIN
   ok:=nextos_auth.redeem_google_staff_invitation(key,'A','https://accounts.google.com',
    CASE WHEN t.id='collision' THEN 'legacy-sub' ELSE t.id||'-sub' END,t.id||'@example.invalid');
   IF t.id='rejected' THEN RAISE EXCEPTION 'trigger rejection not applied'; END IF;
  EXCEPTION WHEN check_violation THEN
   IF t.id<>'rejected' THEN RAISE; END IF;
   ok:=false;
  END;
  IF ok IS DISTINCT FROM (t.id='good') THEN RAISE EXCEPTION 'unexpected redemption gate result'; END IF;
  IF (SELECT enabled FROM nextos_auth.identity WHERE id=t.id) IS DISTINCT FROM ok
  OR (SELECT enabled FROM nextos_auth.membership WHERE identity_id=t.id AND company_id='A') IS DISTINCT FROM ok
  OR EXISTS (SELECT 1 FROM nextos_auth.federated_identity WHERE identity_id=t.id) IS DISTINCT FROM ok
  OR EXISTS (SELECT 1 FROM nextos_auth.google_staff_invitation WHERE token_hash=key AND consumed_at IS NOT NULL) IS DISTINCT FROM ok
  OR EXISTS (SELECT 1 FROM nextos_auth.session WHERE identity_id=t.id)
  THEN RAISE EXCEPTION 'state changed outside atomic enrollment'; END IF;
  IF t.id='good' THEN
   IF nextos_auth.redeem_google_staff_invitation(key,'A','https://accounts.google.com','good-sub','good@example.invalid')
    OR EXISTS (SELECT 1 FROM nextos_auth.identity WHERE id='good' AND password_hash IS NOT NULL)
    THEN RAISE EXCEPTION 'replay/password denial failed'; END IF;
   IF NOT nextos_auth.issue_social_session('google','https://accounts.google.com','good-sub',repeat('b',64),clock_timestamp()+interval '1 hour')
    THEN RAISE EXCEPTION 'post-enrollment Google session denied'; END IF;
  END IF;
 END LOOP;
END
$qa$;
""", """CREATE ROLE qa_stage NOLOGIN;""",
"""DO $qa$ BEGIN
IF has_function_privilege('qa_stage','nextos_auth.issue_staged_google_staff_invitation(text,text,text,uuid,text)','EXECUTE')
OR has_function_privilege('qa_stage','nextos_auth.revoke_staged_google_staff_invitation(text,uuid)','EXECUTE')
OR has_function_privilege('qa_stage','nextos_auth.redeem_reviewed_staged_production(text,text,text,text,text)','EXECUTE')
OR has_function_privilege('qa_stage','nextos_auth.redeem_google_staff_invitation(text,text,text,text,text)','EXECUTE')
OR has_table_privilege('qa_stage','nextos_auth.google_staff_staging_gate','SELECT')
THEN RAISE EXCEPTION 'default permission exposed'; END IF;
END $qa$;"""]
run(db,sql)
print('NEXTOS_STAGED_STAFF_PG16_SINGLE_OK: legacy, successful atomic activation, claim, ACL, role, revocation, tenant, credential rotation, expiry, rollback, password and replay')
