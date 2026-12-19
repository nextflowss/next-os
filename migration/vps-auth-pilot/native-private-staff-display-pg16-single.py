"""Verify exact startup ACL/catalog probes on PostgreSQL 16, offline only."""
from pathlib import Path
import json
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

base = Path(__file__).resolve().parent
binary = Path(sys.argv[1]).resolve(strict=True)
postgres = binary / "postgres"
initdb = binary / "initdb"
version = subprocess.check_output([postgres, "--version"], text=True)
if not re.match(r"postgres \(PostgreSQL\) 16\.", version):
    raise RuntimeError("PostgreSQL 16 test binary required")
database = "nextos_migration_staff_display_qa"
role = "nextos_app_staff_display"
queries = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", """
import {openPrivateStaffDisplay} from './native-private-staff-display.mjs';
const queries=[];
class Capture {
 on(){}
 async query(sql,args){queries.push([sql,args]);return {rows:args?[{permitted:true}]:[{present:true}]};}
 async end(){}
}
await openPrivateStaffDisplay({Pool:Capture,database:'nextos_migration_staff_display_qa',password:'a'.repeat(64)});
console.log(JSON.stringify(queries));
"""], cwd=base, text=True))
acl, params = queries[0]
for k, value in reversed(list(enumerate(params, 1))):
    acl = acl.replace("$" + str(k), "'" + value.replace("'", "''") + "'")
schema = queries[1][0]
with TemporaryDirectory(prefix="nextos-private-display-qa.", dir="/tmp") as root:
    data = Path(root) / "pg"
    subprocess.run([initdb, "-D", data, "--no-locale", "--auth-local=trust", "--auth-host=reject"],
                   check=True, stdout=subprocess.DEVNULL, timeout=30)

    def run(*blocks, db=database):
        sql = "\n\n".join("\n".join(line for line in x.splitlines() if line.strip()) for x in blocks)+"\n\n"
        p = subprocess.run([postgres, "--single", "-j", "-D", data, db],
                           input=sql, text=True, capture_output=True, timeout=30)
        if p.returncode or re.search(r"ERROR:|FATAL:|PANIC:", p.stderr):
            raise RuntimeError(p.stderr)

    def verify(acl_allowed=True, schema_present=True):
        run(f"SET SESSION AUTHORIZATION {role};",
            f"""DO $$ BEGIN
            IF ({acl}) IS DISTINCT FROM {str(acl_allowed).lower()} THEN
             RAISE EXCEPTION 'effective SQL privileges do not meet expectations';
            END IF;
            IF ({schema}) IS DISTINCT FROM {str(schema_present).lower()} THEN
             RAISE EXCEPTION 'SQL reciprocal audit schema does not meet expectations';
            END IF;
            END $$;""")

    run(f"CREATE DATABASE {database};", db="postgres")
    run((base/"schema.sql").read_text(), "CREATE SCHEMA nextos_native;",
        (base/"native-operational-schema.sql").read_text(), (base/"native-staff-display-schema.sql").read_text(), f"""
CREATE ROLE {role} LOGIN NOINHERIT;
REVOKE CREATE,TEMP ON DATABASE {database} FROM PUBLIC;
GRANT USAGE ON SCHEMA nextos_auth,nextos_native TO {role};
GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO {role};
GRANT SELECT(id,email,enabled,credential_version) ON nextos_auth.identity TO {role};
GRANT SELECT(identity_id,company_id,role,enabled) ON nextos_auth.membership TO {role};
GRANT SELECT(company_id,payload,read_ready,manual_task_ready) ON nextos_native.operational_company TO {role};
GRANT SELECT(company_id,identity_id,profile_id,payload) ON nextos_native.operational_profile TO {role};
GRANT SELECT(company_id,profile_id,revision,display_name),INSERT(company_id,profile_id,revision,display_name)
 ON nextos_native.staff_display_revision TO {role};
GRANT SELECT(company_id,profile_id,revision),INSERT(company_id,profile_id,revision,actor_ref)
 ON nextos_native.staff_display_event TO {role};
""")
    verify()
    for permission, relation in [
        ("SELECT(password_hash)", "nextos_auth.identity"),
        ("UPDATE(payload)", "nextos_native.operational_profile"),
        ("DELETE", "nextos_native.staff_display_revision"),
    ]:
        run(f"GRANT {permission} ON {relation} TO {role};")
        verify(acl_allowed=False)
        run(f"REVOKE {permission} ON {relation} FROM {role};")
    run("CREATE FUNCTION nextos_auth.fixture_legacy_function() RETURNS int LANGUAGE SQL AS $$ SELECT 1 $$;")
    verify(acl_allowed=False)
    run("DROP FUNCTION nextos_auth.fixture_legacy_function();")
    verify()
    run("ALTER TABLE nextos_native.staff_display_revision DROP CONSTRAINT staff_display_revision_requires_event;")
    verify(schema_present=False)

print("PG16_PRIVATE_STAFF_DISPLAY_STARTUP_ACL_AND_AUDIT_OK")
