"""Fixture-only verification of function boundary, ownership, ACL and data invariants."""
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

base = Path(__file__).resolve().parent
binary = Path(sys.argv[1]).resolve(strict=True)
postgres, initdb = binary/"postgres", binary/"initdb"
if not re.match(r"postgres \(PostgreSQL\) 16\.", subprocess.check_output([postgres, "--version"], text=True)):
    raise RuntimeError("Disposable PostgreSQL 16 test binary required")
database = "nextos_migration_display_function_qa"

sql = (base/"native-staff-display-function-capability.sql").read_text()
policy = (base.parents[1]/"base44/shared/nextos-access.ts").read_text()
plans = re.findall(r"^  (\w+):", policy.split("export const PLAN_MAX_MODULES")[1].split("export const PLAN_USER_LIMITS")[0], re.M)
modules = re.findall(r'"([a-z_]+)"', policy.split("export const NEXTOS_MODULES")[1].split("as const")[0])
assert re.findall(r'"([a-z_]+)"', re.search(r"m\.v <@ '(.*?)'", sql)[1]) == modules
assert re.findall(r"'(\w+)'", re.search(r"plano' IN \((.*?)\)", sql)[1]) == plans
assert 'if (action === "manage_users") return role === "admin" && canAccessModule(profile, "usuarios");' in policy
assert all('"usuarios"' in definition or 'ALL_MODULES' in definition
           for definition in re.split(r"^  \w+:", policy.split("export const PLAN_MAX_MODULES")[1].split("export const PLAN_USER_LIMITS")[0], flags=re.M)[1:])

fixture = """
CREATE SCHEMA nextos_native;
REVOKE ALL ON SCHEMA nextos_native FROM PUBLIC;
CREATE FUNCTION nextos_auth.fixture_legacy_auth_public() RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
CREATE FUNCTION nextos_native.fixture_legacy_native_public() RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
SELECT id,jsonb_build_object('id',id,'status','ativa','arquivado',false,'plano','business'),ready
FROM (VALUES('company-one',true),('company-two',true),('company-not-ready',false)) c(id,ready);
INSERT INTO nextos_auth.identity(id,email,password_hash,enabled)
SELECT id,id||'@example.test','scrypt.v1.'||repeat('2',32)||'.'||repeat('3',64),enabled
FROM (VALUES('admin-one',true),('admin-no-module',true),('production-one',true),('production-two',true),
 ('admin-not-ready',true),('pending-one',false),('archived-one',true)) i(id,enabled);
INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled)
VALUES('admin-one','company-one','admin',true),('admin-no-module','company-one','admin',true),
 ('production-one','company-one','operations',true),('production-two','company-two','operations',true),
 ('admin-not-ready','company-not-ready','admin',true),('production-two','company-not-ready','operations',true),
 ('pending-one','company-one','operations',false),('archived-one','company-one','operations',true);
INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
SELECT m.company_id,m.identity_id,m.identity_id||'-profile',jsonb_build_object('id',m.identity_id||'-profile',
  'empresa_id',m.company_id,'user_id',m.identity_id,'nome','Preservar', 'email_normalizado',i.email,
  'papel',CASE WHEN m.role='admin' THEN 'admin' ELSE 'producao' END,
  'status',CASE WHEN i.enabled THEN 'ativo' ELSE 'convidado' END,
  'arquivado',i.id='archived-one',
  'modulos_habilitados',CASE WHEN m.role='admin' AND i.id<>'admin-no-module' THEN '["usuarios"]'::jsonb ELSE '["tarefas"]'::jsonb END,
  'categorias_responsabilidade','[]'::jsonb)
FROM nextos_auth.membership m JOIN nextos_auth.identity i ON i.id=m.identity_id;
INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at)
SELECT repeat(c.token,64),i.id,i.credential_version,now()+c.duration FROM nextos_auth.identity i
JOIN (VALUES('admin-one','1',interval '1 hour'),('admin-no-module','2',interval '1 hour'),('production-one','3',interval '1 hour'),
 ('admin-not-ready','4',interval '1 hour'),('admin-one','5',interval '-1 hour')) c(id,token,duration) ON c.id=i.id;
CREATE TABLE nextos_native.fixture_profile_digest AS
SELECT company_id,profile_id,sha256(convert_to(payload::text,'UTF8')) AS digest FROM nextos_native.operational_profile;
"""
assertions = """
DO $test$
BEGIN
 IF NOT has_function_privilege('nextos_app_staff_display_cap','nextos_auth.fixture_legacy_auth_public()','EXECUTE')
 OR NOT has_function_privilege('nextos_app_staff_display_cap','nextos_native.fixture_legacy_native_public()','EXECUTE')
 OR has_schema_privilege('nextos_app_staff_display_cap','nextos_auth','USAGE')
 OR has_schema_privilege('nextos_app_staff_display_cap','nextos_native','USAGE')
 OR has_schema_privilege('nextos_app_staff_display_cap','nextos_staff_display_api','CREATE')
 OR has_function_privilege('nextos_app_staff_display_cap','nextos_staff_display_api.eligible(text,text,text,text[])','EXECUTE')
 OR has_column_privilege('nextos_app_staff_display_cap','nextos_auth.session','token_hash','SELECT')
 OR has_column_privilege('nextos_staff_display_definer','nextos_auth.identity','password_hash','SELECT')
 OR has_column_privilege('nextos_staff_display_definer','nextos_native.operational_profile','payload','UPDATE')
 OR has_table_privilege('nextos_staff_display_definer','nextos_native.staff_display_event','UPDATE,DELETE,TRUNCATE')
 OR EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname IN ('nextos_staff_display_definer','nextos_app_staff_display_cap')
      AND (r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
       OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE r.oid IN(m.member,m.roleid))))
 OR 2<>(SELECT count(*) FROM pg_proc p JOIN pg_roles owner ON owner.oid=p.proowner
    JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='nextos_staff_display_api'
    AND p.prosecdef AND owner.rolname='nextos_staff_display_definer'
    AND p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp','row_security=on'])
 THEN RAISE EXCEPTION 'exact grant boundary mismatch'; END IF;
END;
$test$;
SET ROLE nextos_app_staff_display_cap;
DO $test$
BEGIN
 IF nextos_staff_display_api.append_name(repeat('1',64),'company-one','admin-one',
    'production-one-profile',0,'Display corrigido',repeat('a',64))<>1
 OR nextos_staff_display_api.append_name(repeat('1',64),'company-one','admin-one',
    'production-one-profile',0,'Nome atrasado',repeat('a',64))<>0
 OR nextos_staff_display_api.append_name(repeat('1',64),'company-one','admin-one',
    'pending-one-profile',0,'Não permitido',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('1',64),'company-one','admin-one',
    'archived-one-profile',0,'Não permitido',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('1',64),'company-one','admin-one',
    'admin-one-profile',0,'Não permitido',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('1',64),'company-two','admin-one',
    'production-two-profile',0,'Não permitido',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('1',64),'company-one','production-one',
    'production-one-profile',1,'Ator incorreto',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('2',64),'company-one','admin-no-module',
    'production-one-profile',1,'Módulo ausente',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('3',64),'company-one','production-one',
    'production-one-profile',1,'Perfil incorreto',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('4',64),'company-not-ready','admin-not-ready',
    'production-two-profile',0,'Não está pronto',repeat('a',64))<>-1
 OR nextos_staff_display_api.append_name(repeat('5',64),'company-one','admin-one',
    'production-one-profile',1,'Sessão vencida',repeat('a',64))<>-1
 THEN RAISE EXCEPTION 'scope or revision mismatch'; END IF;
END;
$test$;
RESET ROLE;
"""
verify = """
SET ROLE nextos_app_staff_display_cap;
DO $test$
BEGIN
 IF (SELECT count(*) FROM nextos_staff_display_api.read_names(repeat('1',64),'company-one','admin-one',
   ARRAY['production-one-profile','admin-one-profile','pending-one-profile','production-two-profile']))<>1
 OR NOT EXISTS(SELECT 1 FROM nextos_staff_display_api.read_names(repeat('1',64),'company-one','admin-one',
   ARRAY['production-one-profile']) WHERE revision=1 AND display_name='Display corrigido')
 OR EXISTS(SELECT 1 FROM nextos_staff_display_api.read_names(repeat('3',64),'company-one','production-one',
   ARRAY['production-one-profile']))
 THEN RAISE EXCEPTION 'read scope or persistence mismatch'; END IF;
END;
$test$;
RESET ROLE;
DO $test$
BEGIN
 IF (SELECT count(*) FROM nextos_native.staff_display_revision)<>1
 OR (SELECT count(*) FROM nextos_native.staff_display_event)<>1
 OR EXISTS(SELECT 1 FROM nextos_native.operational_profile p
       FULL JOIN nextos_native.fixture_profile_digest d USING(company_id,profile_id)
       WHERE sha256(convert_to(p.payload::text,'UTF8')) IS DISTINCT FROM d.digest)
 THEN RAISE EXCEPTION 'append or signed profile changed unexpectedly'; END IF;
END;
$test$;
"""

rollback = """
-- Induce an audit-sink outage in the fixture only: the projection must roll back.
REVOKE INSERT(actor_ref) ON nextos_native.staff_display_event FROM nextos_staff_display_definer;
SET ROLE nextos_app_staff_display_cap;
DO $test$
BEGIN
 BEGIN
  PERFORM nextos_staff_display_api.append_name(repeat('1',64),'company-one','admin-one','production-one-profile',1,
   'Não confirmar sem evento',repeat('a',64));
  RAISE EXCEPTION 'unexpected commit without audit';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END;
$test$;
RESET ROLE;
GRANT INSERT(actor_ref) ON nextos_native.staff_display_event TO nextos_staff_display_definer;
"""

launch_source=(base/"native-private-staff-display-function.mjs").read_text()
def extraction(name,source=launch_source):
    return re.search(r"export const "+name+r"=`(.*?)`;",source,re.S)[1]
acl=extraction("displayFunctionAclSql")
routine=extraction("displayFunctionCatalogSql")
schemas=extraction("staffDisplaySchemaSql",(base/"native-private-staff-display.mjs").read_text())
roles=["'nextos_app_staff_display_cap'","'nextos_staff_display_definer'",f"'{database}'","'nextos_staff_display_api'"]
import json
def permissions(kind):
    body=re.search(r"const "+kind+r"=\{(.*?)\};",launch_source,re.S)[1]
    return {match[1]:re.findall(r"'([^']+)'",match[2]) for match in re.finditer(r"'([^']+)':\[([^]]+)\]",body)}
spec={table+'.'+col:{'s':True,'i':False} for table,cols in permissions("reads").items() for col in cols}
for table,cols in permissions("inserts").items():
    for col in cols:
        spec.setdefault(table+'.'+col,{'s':False})['i']=True
def bind(source,args):
    for i,arg in reversed(list(enumerate(args,1))):
        source=source.replace('$'+str(i),arg)
    return source
bound_acl=bind(acl,roles+["'"+json.dumps(spec)+"'"])
bound_routines=bind(routine,[roles[1],roles[0],roles[3]])
# Fixture sets direct-login semantics without opening a network socket or using real credentials.
direct_begin=f"""ALTER ROLE nextos_app_staff_display_cap LOGIN;
 REVOKE TEMP ON DATABASE {database} FROM PUBLIC;
 SET SESSION AUTHORIZATION nextos_app_staff_display_cap;"""
direct_end="RESET SESSION AUTHORIZATION;"
def expect_guard(ok):
    return f"""DO $probe$
BEGIN
 IF (SELECT permitted FROM ({bound_acl}) AS acl) IS DISTINCT FROM {'true' if ok else 'false'}
  THEN RAISE EXCEPTION 'startup ACL probe must fail closed'; END IF;
END;
$probe$;"""
signatures=f"""DO $probe$
BEGIN
 IF (SELECT count(*) FROM ({bound_routines}) AS r
   WHERE owner AND settings AND private_acl AND definer=callable
   AND CASE name
    WHEN 'eligible' THEN NOT definer AND args='text, text, text, text[]' AND result='TABLE(profile_id text)' AND lang='sql' AND volatility='s'
    WHEN 'read_names' THEN definer AND args='text, text, text, text[]' AND result='TABLE(profile_id text, revision integer, display_name text)' AND lang='sql' AND volatility='s'
    WHEN 'append_name' THEN definer AND args='text, text, text, text, integer, text, text' AND result='integer' AND lang='plpgsql' AND volatility='v'
    ELSE false END
   AND encode(sha256(convert_to(source,'UTF8')),'hex') IN ({', '.join("'"+d+"'" for d in re.findall(r"digest:'([a-f0-9]+)'",launch_source))}))<>3
 OR (SELECT present FROM ({schemas}) AS schema_check) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'startup catalog or audit probe mismatch'; END IF;
END;
$probe$;"""

with TemporaryDirectory(prefix="nextos-staff-display-function-pg16.",dir="/tmp") as directory:
    data = Path(directory)/"pg"
    subprocess.run([initdb, "-D", data, "--no-locale", "--encoding=UTF8", "--auth-local=trust", "--auth-host=reject"],
                   check=True, stdout=subprocess.DEVNULL, timeout=30)
    def run(db, *blocks):
        source = "\n\n".join("\n".join(x for x in b.splitlines() if x.strip()) for b in blocks)+"\n\n"
        result = subprocess.run([postgres, "--single", "-j", "-D", data, db], input=source,
                                text=True, capture_output=True, timeout=30)
        if result.returncode or re.search(r"ERROR:|FATAL:|PANIC:", result.stderr):
            raise RuntimeError('\n'.join(line for line in result.stderr.splitlines() if any(
                marker in line for marker in ('ERROR:','FATAL:','PANIC:','CONTEXT:','LINE ','NOTICE:'))))
    run("postgres", f"CREATE DATABASE {database};")
    run(database, (base/"schema.sql").read_text(), fixture.split("INSERT INTO")[0],
        (base/"native-operational-schema.sql").read_text(),
        (base/"native-staff-display-schema.sql").read_text(), sql,
        "INSERT INTO"+fixture.split("INSERT INTO",1)[1])
    run(database,"SET default_transaction_isolation TO 'serializable';",assertions)
    run(database,"SET default_transaction_isolation TO 'serializable';",rollback)
    run(database,verify)
    run(database,direct_begin,expect_guard(True),signatures,direct_end)
    for provision, revert in (
        ("GRANT USAGE ON SCHEMA nextos_auth TO PUBLIC;","REVOKE USAGE ON SCHEMA nextos_auth FROM PUBLIC;"),
        ("GRANT SELECT(password_hash) ON nextos_auth.identity TO nextos_app_staff_display_cap;",
         "REVOKE SELECT(password_hash) ON nextos_auth.identity FROM nextos_app_staff_display_cap;"),
        ("GRANT SELECT(password_hash) ON nextos_auth.identity TO nextos_staff_display_definer;",
         "REVOKE SELECT(password_hash) ON nextos_auth.identity FROM nextos_staff_display_definer;"),
    ):
        run(database,provision)
        run(database,"SET SESSION AUTHORIZATION nextos_app_staff_display_cap;",expect_guard(False),direct_end)
        run(database,revert)
        run(database,"SET SESSION AUTHORIZATION nextos_app_staff_display_cap;",expect_guard(True),signatures,direct_end)
print("PG16_STAFF_DISPLAY_FUNCTION_CAPABILITY_BOUNDARY_OK")
