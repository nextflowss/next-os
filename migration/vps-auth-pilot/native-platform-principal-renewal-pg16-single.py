"""Run with a fresh disposable PostgreSQL 16 QA cluster. No network or live DB."""
from pathlib import Path
import os
import re
import subprocess
import sys

base = Path(__file__).resolve().parent
data = os.environ["QA_DATA"]
if not re.fullmatch(r"/tmp/nextos-renewal-pg16\.[A-Za-z0-9]+/db", data):
    raise RuntimeError("Fresh QA-only cluster required")

def run(database, statements):
    sql = "\n\n".join("\n".join(x for x in s.splitlines() if x.strip()) for s in statements) + "\n\n"
    p = subprocess.run([sys.argv[1], "--single", "-j", "-D", data, database],
                       input=sql, text=True, capture_output=True)
    if p.returncode or re.search(r"ERROR:|FATAL:|PANIC:", p.stderr):
        raise RuntimeError('\n'.join(x for x in p.stderr.splitlines() if any(k in x for k in ('ERROR:', 'FATAL:', 'PANIC:', 'CONTEXT:'))))

db = "nextos_migration_principal_digest_qa"
run("postgres", [f"CREATE DATABASE {db};", "CREATE ROLE nextos_app_google_renewal NOLOGIN NOINHERIT;"])
schemas = [(base / f).read_text() for f in ("schema.sql", "staff-federated-schema.sql", "native-social-schema.sql")]
schemas += ["CREATE SCHEMA nextos_native; REVOKE ALL ON SCHEMA nextos_native FROM PUBLIC;"]
schemas += [(base / f).read_text() for f in ("native-operational-schema.sql", "native-platform-principal.sql",
 "native-platform-principal-activation.sql", "native-platform-principal-digest-activation.sql", "native-platform-principal-renewal.sql",
 "native-platform-principal-renewal-ttl.sql")]
fixture = (base / "native-platform-principal-digest-activation.qa.sql").read_text()

def before(anchor, extra):
    global fixture
    if fixture.count(anchor) != 1:
        raise RuntimeError("QA fixture anchor drift")
    fixture = fixture.replace(anchor, extra + "\n" + anchor)

before(" IF NOT nextos_platform.issue_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',privileged,now()+interval '1 hour')", """
 IF nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('9',64),now()+interval '15 minutes')
 OR EXISTS(SELECT 1 FROM nextos_platform.principal_grant WHERE grant_id=grant_id_param)
 THEN RAISE EXCEPTION 'armed but unconsumed invitation was activated by renewal'; END IF;
""")
before(" SELECT activated_at INTO audit_time", """
 IF NOT nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('9',64),now()+interval '2 hours')
 THEN RAISE EXCEPTION 'exact active principal could not renew'; END IF;
 IF NOT nextos_platform.can_read_principal_context(repeat('9',64),'fixture-platform')
 OR nextos_platform.can_read_principal_context(repeat('9',64),'fixture-external')
 OR nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','normal-subject',repeat('8',64),now()+interval '15 minutes')
 OR nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://untrusted.invalid','approved-subject',repeat('8',64),now()+interval '15 minutes')
 OR nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('6',64),now()+interval '3 hours')
 OR NOT EXISTS(SELECT 1 FROM nextos_auth.session s JOIN nextos_platform.google_session_proof p USING(token_hash)
  WHERE s.token_hash=repeat('9',64) AND s.expires_at=p.valid_until
   AND s.expires_at<=clock_timestamp()+interval '2 hours' AND s.expires_at>clock_timestamp()+interval '119 minutes')
 THEN RAISE EXCEPTION 'renewal did not preserve issuer, identity, tenancy and expiry'; END IF;
 UPDATE nextos_platform.principal_digest_nomination
 SET staged_at=clock_timestamp()-interval '30 minutes',armed_at=clock_timestamp()-interval '25 minutes',
 expires_at=clock_timestamp()-interval '20 minutes',consumed_at=clock_timestamp()-interval '24 minutes'
 WHERE grant_id=grant_id_param;
 IF NOT nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('8',64),now()+interval '15 minutes')
 THEN RAISE EXCEPTION 'consumed activation must be reusable after the private window closes'; END IF;
""")
before(" UPDATE nextos_auth.membership SET enabled=true", """
 IF nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('7',64),now()+interval '15 minutes')
 THEN RAISE EXCEPTION 'renewal revived a disabled member'; END IF;
""")
before("END\n$qa$;", """
 IF nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('7',64),now()+interval '15 minutes')
 OR nextos_platform.is_renewal_google_principal(grant_id_param,'https://accounts.google.com','approved-subject') IS DISTINCT FROM true
 OR nextos_platform.is_renewal_google_principal(grant_id_param,'https://accounts.google.com','normal-subject') IS DISTINCT FROM false
 OR nextos_platform.is_renewal_google_principal(gen_random_uuid(),'https://accounts.google.com','normal-subject') IS NOT NULL
 THEN RAISE EXCEPTION 'revoked principal could renew or fall back'; END IF;
""")
acl = """
DO $qa$ BEGIN
 IF has_function_privilege('nextos_app_google_renewal','nextos_platform.issue_renewal_google_principal_session(uuid,text,text,text,timestamptz)','EXECUTE')
 THEN RAISE EXCEPTION 'renewal role had a default grant'; END IF;
END $qa$;
GRANT USAGE ON SCHEMA nextos_platform TO nextos_app_google_renewal;
GRANT EXECUTE ON FUNCTION nextos_platform.issue_renewal_google_principal_session(uuid,text,text,text,timestamptz),
 nextos_platform.is_renewal_google_principal(uuid,text,text) TO nextos_app_google_renewal;
DO $qa$ BEGIN
 IF has_function_privilege('nextos_app_google_renewal','nextos_platform.arm_principal_digest_nomination(uuid,uuid)','EXECUTE')
 OR has_function_privilege('nextos_app_google_renewal','nextos_platform.issue_google_principal_session(uuid,text,text,text,timestamptz)','EXECUTE')
 OR has_table_privilege('nextos_app_google_renewal','nextos_auth.identity','SELECT,UPDATE')
 OR has_table_privilege('nextos_app_google_renewal','nextos_platform.principal_digest_nomination','SELECT,UPDATE')
 THEN RAISE EXCEPTION 'public role has private activation or data capability'; END IF;
END $qa$;
"""
run(db, [*schemas, fixture, acl])
print("NEXTOS_PUBLIC_GOOGLE_RENEWAL_PG16_OK")
