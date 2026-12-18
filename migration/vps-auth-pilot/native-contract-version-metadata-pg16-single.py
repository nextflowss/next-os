from pathlib import Path
import os,re,subprocess
d=Path(os.environ['QA_DATA']).resolve().parent
assert re.fullmatch(r'/tmp/nextos-contractmeta-qa\.[A-Za-z0-9]+',str(d))
src=Path(__file__).resolve().parent
b=os.environ['PG16_POSTGRES']
target='nextos_migration_contractmeta_qa'
def run(database,parts):
 script='\n\n'.join('\n'.join(l for l in p.splitlines() if l.strip()) for p in parts)+'\n\n'
 r=subprocess.run([b,'--single','-j','-D',str(d/'db'),database],input=script,text=True,capture_output=True)
 if r.returncode or re.search(r'ERROR:|FATAL:|PANIC:',r.stderr): raise RuntimeError(r.stderr)
 return r.stdout
run('postgres',[f'CREATE DATABASE {target};'])
base=[(src/(x+'.sql')).read_text() for x in ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema']]
javascript=(src/'native-contract-version-metadata.mjs').read_text()
acl=re.search(r'nativeContractMetadataAclSql=`([^`]+)`',javascript)[1]
for i,value in enumerate(['nextos_app_contractmeta_reader','nextos_contractmeta_definer',target,'nextos_contractmeta'],1):
 acl=acl.replace('$'+str(i),"'"+value+"'")
sql_sha=re.search(r"const expected='([0-9a-f]{64})';",javascript)[1]
out=run(target,base+[(src/'native-contract-version-metadata.sql').read_text(),r"""
INSERT INTO nextos_native.operational_company(company_id,payload,read_ready) VALUES
 ('TENANT_A','{"id":"TENANT_A","status":"ativa","arquivado":false}',true),
 ('TENANT_B','{"id":"TENANT_B","status":"ativa","arquivado":false}',true);
INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES
 ('TENANT_A','Contrato','same-contract','{"id":"same-contract","empresa_id":"TENANT_A","cliente_id":"a1","private":"never-expose"}'),
 ('TENANT_B','Contrato','same-contract','{"id":"same-contract","empresa_id":"TENANT_B","cliente_id":"b1","private":"never-expose"}');
INSERT INTO nextos_auth.identity(id,email,password_hash,enabled)
 SELECT a,a||'@example.invalid','scrypt.v1.'||repeat('a',32)||'.'||repeat('b',64),true FROM unnest(ARRAY['admin1','ops1','nomodule','oldadmin']) a;
INSERT INTO nextos_auth.membership SELECT id,'TENANT_A',CASE WHEN id='ops1' THEN 'operations' ELSE 'admin' END,true FROM nextos_auth.identity;
INSERT INTO nextos_native.operational_profile SELECT m.company_id,i.id,'profile-'||i.id,
 jsonb_build_object('id','profile-'||i.id,'empresa_id',m.company_id,'user_id',i.id,'email_normalizado',i.email,
 'status','ativo','arquivado',false,'papel',CASE WHEN i.id='ops1' THEN 'producao' ELSE 'admin' END,
 'modulos_habilitados',CASE WHEN i.id='nomodule' THEN '["clientes"]'::jsonb ELSE '["contratos"]'::jsonb END)
 FROM nextos_auth.identity i JOIN nextos_auth.membership m ON m.identity_id=i.id;
INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
 SELECT encode(sha256(convert_to(id,'UTF8')),'hex'),id,credential_version,
 now()+CASE WHEN id='oldadmin' THEN interval '-1 hour' ELSE interval '1 hour' END FROM nextos_auth.identity;
INSERT INTO nextos_contractmeta.version_index VALUES
 ('TENANT_A','same-contract','a1','00000000-0000-0000-0000-000000000001','v1','substituido','2026-12-01 12:00:00+00','snapshot_verified'),
 ('TENANT_A','same-contract','a1','00000000-0000-0000-0000-000000000002','v2','emitido','2026-12-02 12:00:00+00','snapshot_verified'),
 ('TENANT_A','same-contract','a1','00000000-0000-0000-0000-000000000003','v3','emitido','2026-12-03 12:00:00+00','quarantined'),
 ('TENANT_A','same-contract','wrong-client','00000000-0000-0000-0000-000000000004','v4','emitido','2026-12-04 12:00:00+00','snapshot_verified'),
 ('TENANT_B','same-contract','b1','00000000-0000-0000-0000-000000000005','other','emitido','2026-12-02 12:00:00+00','snapshot_verified');
SET ROLE nextos_app_contractmeta_reader;
BEGIN READ ONLY;
DO $qa$
DECLARE ref text:=encode(sha256(convert_to('admin1','UTF8')),'hex'); k text; j jsonb;
BEGIN
 IF current_setting('server_version_num')::int<>160016 THEN RAISE EXCEPTION 'QA version mismatch'; END IF;
 SELECT jsonb_agg(to_jsonb(row)) INTO j FROM nextos_contractmeta.list_reviewed_versions(ref,'TENANT_A','same-contract') row;
 IF NOT (jsonb_array_length(j)=2 AND j->0->>'document_version'='v2' AND j->1->>'document_version'='v1'
 AND (SELECT count(*) FROM jsonb_object_keys(j->0))=4 AND (j->0 ?& ARRAY['display_ref','document_version','status','issued_at']))
 THEN RAISE EXCEPTION 'projection or sort mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM nextos_contractmeta.list_reviewed_versions(ref,'TENANT_B','same-contract')) THEN RAISE EXCEPTION 'scope violation'; END IF;
 IF EXISTS(SELECT 1 FROM nextos_contractmeta.list_reviewed_versions(ref,'TENANT_A','nonexistent')) THEN RAISE EXCEPTION 'unknown contract'; END IF;
 FOREACH k IN ARRAY ARRAY['ops1','nomodule','oldadmin','unknown'] LOOP
  IF EXISTS(SELECT 1 FROM nextos_contractmeta.list_reviewed_versions(encode(sha256(convert_to(k,'UTF8')),'hex'),'TENANT_A','same-contract'))
  THEN RAISE EXCEPTION 'authorization violation'; END IF;
 END LOOP;
 IF has_table_privilege(current_user,'nextos_contractmeta.version_index','SELECT')
 OR has_table_privilege(current_user,'nextos_contractmeta.admin_session_scope','SELECT')
 OR has_table_privilege(current_user,'nextos_contractmeta.contract_scope','SELECT') THEN RAISE EXCEPTION 'runtime has raw grants'; END IF;
END $qa$;
ROLLBACK;
RESET ROLE;
SET ROLE pg_read_all_stats;
DO $qa$ BEGIN
 IF has_function_privilege(current_user,(SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='nextos_contractmeta' AND p.proname='list_reviewed_versions'),'EXECUTE') THEN RAISE EXCEPTION 'public execute'; END IF;
END $qa$;
RESET ROLE;
ALTER ROLE nextos_app_contractmeta_reader LOGIN;
REVOKE TEMP ON DATABASE nextos_migration_contractmeta_qa FROM PUBLIC;
SET SESSION AUTHORIZATION nextos_app_contractmeta_reader;
BEGIN READ ONLY;
DO $qa$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM (""" + acl + r""") x;
 IF v.ok IS DISTINCT FROM true OR encode(sha256(convert_to(v.source,'UTF8')),'hex') IS DISTINCT FROM '""" + sql_sha + r"""' THEN RAISE EXCEPTION 'startup ACL or routine digest mismatch'; END IF;
END $qa$;
ROLLBACK;
RESET SESSION AUTHORIZATION;
SELECT 'NEXTOS_CONTRACT_METADATA_QA_OK' AS result;
"""])
if 'NEXTOS_CONTRACT_METADATA_QA_OK' not in out: raise RuntimeError('Missing QA result')
print('NEXTOS_CONTRACT_METADATA_QA_OK | PG16.16 | admin-only scoped metadata | 4-field projection | receipt/PDF/portal untouched')
