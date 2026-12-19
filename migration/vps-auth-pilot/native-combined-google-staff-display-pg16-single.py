"""Exact renewal routines + display edit in one disposable PostgreSQL 16 DB."""
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

base = Path(__file__).resolve().parent
binary = Path(sys.argv[1]).resolve(strict=True)
postgres, initdb = binary/"postgres", binary/"initdb"
if not re.match(r"postgres \(PostgreSQL\) 16\.", subprocess.check_output([postgres, "--version"], text=True)):
    raise RuntimeError("PostgreSQL 16 test binary required")
database = "nextos_migration_principal_digest_qa"
fixture = (base/"native-platform-principal-digest-activation.qa.sql").read_text()

def before(anchor, extra):
    global fixture
    if fixture.count(anchor) != 1:
        raise RuntimeError("isolated fixture anchor drift")
    fixture = fixture.replace(anchor, extra + "\n" + anchor)

source = (base/"native-staff-display.mjs").read_text()
mutation = re.search(r"db\.query\(`(INSERT INTO nextos_native\.staff_display_revision.*?RETURNING revision)`", source, re.S)[1]
audit = re.search(r"db\.query\(`(INSERT INTO nextos_native\.staff_display_event.*?RETURNING revision)`", source, re.S)[1]

def bind(stmt, args):
    for n, value in reversed(list(enumerate(args, 1))):
        stmt = stmt.replace("$"+str(n), str(value) if type(value) is int else "'"+value.replace("'", "''")+"'")
    return stmt.replace(" RETURNING revision", "")+";"

snapshot = """SELECT jsonb_build_object(
 'identity',(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM nextos_auth.identity i),
 'membership',(SELECT jsonb_agg(to_jsonb(m) ORDER BY m.company_id,m.identity_id) FROM nextos_auth.membership m),
 'sessions',(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.token_hash) FROM nextos_auth.session s),
 'subject',(SELECT jsonb_agg(to_jsonb(f) ORDER BY f.provider,f.issuer,f.subject) FROM nextos_auth.federated_identity f),
 'profile',(SELECT jsonb_agg(encode(sha256(convert_to(p.payload::text,'UTF8')),'hex') ORDER BY p.company_id,p.profile_id) FROM nextos_native.operational_profile p),
 'nomination',(SELECT jsonb_agg(to_jsonb(n) ORDER BY n.grant_id) FROM nextos_platform.principal_digest_nomination n),
 'proof',(SELECT jsonb_agg(to_jsonb(k) ORDER BY k.token_hash) FROM nextos_platform.google_session_proof k),
 'principal',(SELECT jsonb_agg(to_jsonb(g) ORDER BY g.grant_id) FROM nextos_platform.principal_grant g))"""
before(" audit_time timestamptz;", " display_snapshot jsonb;\n display_after jsonb;")
before(" SELECT activated_at INTO audit_time", """
 INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
 SELECT 'fixture-platform',id,'fixture-name-target',jsonb_build_object(
 'id','fixture-name-target','empresa_id','fixture-platform','user_id',id,'nome','Original',
 'email_normalizado',email,'papel','producao','status','ativo','arquivado',false,
 'modulos_habilitados',jsonb_build_array('tarefas'),'categorias_responsabilidade',jsonb_build_array('edicao'))
 FROM nextos_auth.identity WHERE id='fixture-normal';
 IF NOT nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('1',64),now()+interval '2 hours')
 OR NOT nextos_auth.issue_social_session('google','https://accounts.google.com','normal-subject',repeat('2',64),now()+interval '8 hours')
 THEN RAISE EXCEPTION 'issuance before edit failed'; END IF;
 """+snapshot+""" INTO display_snapshot;
 """+bind(mutation, ["fixture-platform","fixture-name-target",1,"Nome revisto",0])+"""
 """+bind(audit, ["fixture-platform","fixture-name-target",1,"a"*64])+"""
 SET CONSTRAINTS ALL IMMEDIATE;
 """+snapshot+""" INTO display_after;
 IF display_snapshot IS DISTINCT FROM display_after
 OR NOT EXISTS(SELECT 1 FROM nextos_native.staff_display_revision r JOIN nextos_native.staff_display_event e USING(company_id,profile_id,revision)
  WHERE r.profile_id='fixture-name-target' AND r.display_name='Nome revisto' AND r.revision=1)
 THEN RAISE EXCEPTION 'display edit touched auth state or did not persist with audit'; END IF;
 IF NOT nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','approved-subject',repeat('3',64),now()+interval '2 hours')
 OR NOT nextos_auth.issue_social_session('google','https://accounts.google.com','normal-subject',repeat('4',64),now()+interval '8 hours')
 THEN RAISE EXCEPTION 'issuance after edit failed'; END IF;
 -- Subsequent statement: the STABLE context check must observe the new proof.
 IF nextos_auth.issue_social_session('google','https://accounts.google.com','approved-subject',repeat('5',64),now()+interval '8 hours')
 OR nextos_platform.issue_renewal_google_principal_session(grant_id_param,'https://accounts.google.com','normal-subject',repeat('6',64),now()+interval '2 hours')
 THEN RAISE EXCEPTION 'issuer separation changed after edit'; END IF;
 IF NOT nextos_platform.can_read_principal_context(repeat('3',64),'fixture-platform')
 OR nextos_platform.can_read_principal_context(repeat('3',64),'fixture-external')
 THEN RAISE EXCEPTION 'principal tenancy changed after edit'; END IF;
""")
with TemporaryDirectory(prefix="nextos-combined-display-pg16.", dir="/tmp") as root:
    data = Path(root)/"pg"
    subprocess.run([initdb, "-D", data, "--no-locale", "--auth-local=trust", "--auth-host=reject"],
                   check=True, stdout=subprocess.DEVNULL, timeout=30)

    def run(db, blocks):
        sql = "\n\n".join("\n".join(x for x in b.splitlines() if x.strip()) for b in blocks)+"\n\n"
        p = subprocess.run([postgres, "--single", "-j", "-D", data, db],
                           input=sql, text=True, capture_output=True, timeout=30)
        if p.returncode or re.search(r"ERROR:|FATAL:|PANIC:", p.stderr):
            raise RuntimeError('\n'.join(x for x in p.stderr.splitlines() if any(k in x for k in ('ERROR:','FATAL:','PANIC:','CONTEXT:'))))

    run("postgres", [f"CREATE DATABASE {database};"])
    schemas = ["schema.sql", "staff-federated-schema.sql", "native-social-schema.sql"]
    remaining = ["native-operational-schema.sql", "native-platform-principal.sql", "native-platform-principal-activation.sql",
                 "native-platform-principal-digest-activation.sql", "native-platform-principal-renewal.sql",
                 "native-platform-principal-renewal-ttl.sql", "native-staff-display-schema.sql"]
    run(database, [(base/f).read_text() for f in schemas]+["CREATE SCHEMA nextos_native;"]
        +[(base/f).read_text() for f in remaining]+[fixture])
print("PG16_COMBINED_GOOGLE_DISPLAY_AND_ISSUER_PARITY_OK")
