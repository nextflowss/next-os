"""Test exact marker SQL with existing restricted operational grants in disposable PG16."""
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

base = Path(__file__).resolve().parent
binary = Path(sys.argv[1]).resolve(strict=True)
postgres, initdb = binary/"postgres", binary/"initdb"
if not re.match(r"postgres \(PostgreSQL\) 16\.", subprocess.check_output([postgres, "--version"], text=True)):
    raise RuntimeError("PostgreSQL 16 fixture binary required")
database = "nextos_migration_crm_marker_qa"
source = (base/"native-crm-duplicate-marker.mjs").read_text()
def stmt(pattern, args):
    text = re.search(r"db\.query\(`("+pattern+r".*?)`", source, re.S)[1]
    for key, arg in reversed(list(enumerate(args, 1))):
        text = text.replace("$"+str(key), arg)
    return text
values = ["'company-fixture'", "'client-fixture'"]
canonical = stmt("SELECT payload,revision::text",values)+" FOR UPDATE"
listing = stmt("SELECT display_name,person_type,status,archived",values)+" FOR SHARE"
gate = stmt("SELECT g.write_ready",["'company-fixture'","'admin-fixture'","'admin-profile'"])
edit = stmt("UPDATE nextos_native.client",values+["true", "1"])
receipt = stmt("INSERT INTO nextos_native.crm_lifecycle_command",
               ["'company-fixture'","'native_crm_marker:11111111-1111-4111-8111-111111111111'",
                "'admin-fixture'","'client-fixture'","repeat('a',64)","2"])
atomic_failure = stmt("UPDATE nextos_native.client",values+["false","2"])
grant_ref=(base/"native-private-role-grants.sql").read_text()
role_grants=["CREATE ROLE nextos_app_operational NOLOGIN NOINHERIT;",
 "GRANT USAGE ON SCHEMA nextos_native TO nextos_app_operational;"]
for line in grant_ref.splitlines():
    if " TO nextos_app_operational;" not in line:
        continue
    if (line.startswith("GRANT USAGE ON SCHEMA nextos_read_model") or "crm_gate,nextos_native.crm_write_grant," in line
        or "INSERT(company_id,client_id,payload)" in line or "INSERT(company_id,client_id,display_name," in line
        or "ON nextos_native.crm_lifecycle_command " in line):
        role_grants.append(line)
role_grants.append("GRANT SELECT ON nextos_native.client,nextos_native.operational_profile TO nextos_app_operational;")
fixture = """
INSERT INTO nextos_auth.identity(id,email,password_hash,enabled)
VALUES('admin-fixture','admin-fixture@example.test','scrypt.v1.'||repeat('0',32)||'.'||repeat('1',64),true);
INSERT INTO nextos_auth.membership VALUES('admin-fixture','company-fixture','admin',true);
INSERT INTO nextos_native.crm_gate VALUES('company-fixture',false);
INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
VALUES('company-fixture','{"id":"company-fixture","status":"ativa","arquivado":false,"plano":"start"}',true);
INSERT INTO nextos_native.operational_profile VALUES('company-fixture','admin-fixture','admin-profile',
 '{"id":"admin-profile","empresa_id":"company-fixture","user_id":"admin-fixture","email_normalizado":"admin-fixture@example.test",
 "status":"ativo","arquivado":false,"papel":"admin","modulos_habilitados":["clientes"],"categorias_responsabilidade":[]}');
INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES('company-fixture','client-fixture',
 '{"empresa_id":"company-fixture","id":"client-fixture","nome":"Original","tipo_pessoa":"pf","status":"ativo","archived_hint":"keep","driveFolderId":"original","observacoes":"Original"}');
INSERT INTO nextos_read_model.client_summary VALUES('company-fixture','client-fixture','Original','pf','ativo',false);
CREATE TABLE nextos_native.baseline_fixture AS SELECT payload FROM nextos_native.client;
"""
proof=f"""
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL ROLE nextos_app_operational;
DO $test$
DECLARE r record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM ({gate}) q WHERE write_ready=false AND digest ~ '^[0-9a-f]{{64}}$') THEN RAISE EXCEPTION 'expected gate OFF'; END IF;
 SELECT * INTO r FROM ({canonical}) q;
 IF r.revision<>'1' THEN RAISE EXCEPTION 'expected canonical row lock'; END IF;
 SELECT * INTO r FROM ({listing}) q;
 IF r.display_name<>'Original' OR r.archived THEN RAISE EXCEPTION 'expected listing row lock'; END IF;
 {edit} INTO r;
 IF r.revision<>'2' THEN RAISE EXCEPTION 'marker write not confirmed'; END IF;
 {receipt};
END;
$test$;
COMMIT;
"""
revoke_audit="REVOKE INSERT(fingerprint) ON nextos_native.crm_lifecycle_command FROM nextos_app_operational;"
audit_failure=f"""
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL ROLE nextos_app_operational;
DO $test$
BEGIN
 BEGIN
  PERFORM 1 FROM ({canonical}) q;
  {atomic_failure.replace(' RETURNING revision::text','')};
  {receipt.replace("'native_crm_marker:11111111-1111-4111-8111-111111111111'",
   "'native_crm_marker:22222222-2222-4222-8222-222222222222'")};
  RAISE EXCEPTION 'fixture allowed write without audit';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END;
$test$;
COMMIT;
"""
verify="""
DO $test$
BEGIN
 IF (SELECT count(*) FROM nextos_native.crm_lifecycle_command)<>1
 OR (SELECT count(*) FROM nextos_native.crm_write_grant)<>0
 OR (SELECT count(*) FROM nextos_read_model.staff_client_grant)<>0
 OR NOT EXISTS(
  SELECT 1 FROM nextos_native.client c CROSS JOIN nextos_native.baseline_fixture b
  JOIN nextos_read_model.client_summary s ON s.company_id='company-fixture' AND s.client_id='client-fixture'
  WHERE c.revision=2 AND c.payload->'duplicidade_sinalizada'='true'::jsonb AND c.payload-'duplicidade_sinalizada'=b.payload
   AND s.display_name='Original' AND s.person_type='pf' AND s.status='ativo' AND NOT s.archived)
 THEN RAISE EXCEPTION 'marker, listing or receipt invariance failed'; END IF;
END;
$test$;
"""
schema_names=["schema.sql","staff-projects-schema.sql","staff-clients-schema.sql","native-crm-schema.sql","native-crm-lifecycle-schema.sql","native-operational-schema.sql"]
with TemporaryDirectory(prefix="nextos-crm-marker-pg16.",dir="/tmp") as directory:
    data = Path(directory)/"pg"
    subprocess.run([initdb, "-D", data, "--no-locale", "--encoding=UTF8", "--auth-local=trust", "--auth-host=reject"],
                   check=True, stdout=subprocess.DEVNULL,timeout=30)
    def run(db, *blocks):
        sql="\n\n".join("\n".join(x for x in b.splitlines() if x.strip()) for b in blocks)+"\n\n"
        proc=subprocess.run([postgres,"--single","-j","-D",data,db],input=sql,
                            text=True,capture_output=True,timeout=30)
        if proc.returncode or re.search(r"ERROR:|FATAL:|PANIC:",proc.stderr):
            raise RuntimeError(proc.stderr)
    run("postgres",f"CREATE DATABASE {database};")
    run(database,*[(base/name).read_text() for name in
     schema_names],
     "\n".join(role_grants),fixture)
    run(database,proof,revoke_audit,audit_failure)
    run(database,verify)
print("PG16_NATIVE_CRM_MARKER_SCOPED_EXISTING_GRANTS_ATOMIC_OK")
