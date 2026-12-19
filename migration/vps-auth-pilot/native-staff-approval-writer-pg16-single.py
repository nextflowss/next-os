"""QA only: PostgreSQL 16 single-user mode in a newly initialized temporary data dir."""
from pathlib import Path
import json
import os
import re
import subprocess
import sys

base = Path(__file__).resolve().parent
data = os.getenv("QA_DATA", "")
if not re.fullmatch(r"/tmp/nextos-approval-writer-single\.[A-Za-z0-9]+/db", data):
    raise RuntimeError("Fresh QA-only PG16 data directory is required")

def run(database, statements):
    sql = "\n\n".join("\n".join(x for x in s.splitlines() if x.strip()) for s in statements) + "\n\n"
    result = subprocess.run([sys.argv[1], "--single", "-j", "-D", data, database],
                            input=sql, text=True, capture_output=True, check=False)
    if result.returncode or re.search(r"ERROR:|FATAL:|PANIC:", result.stderr):
        raise RuntimeError(next((line for line in result.stderr.splitlines()
                                 if re.search(r"ERROR:|FATAL:|PANIC:", line)), "PG16 QA failed"))
    return result.stdout

db = "nextos_migration_approval_writer_qa"
definitions = [*( (base / f).read_text() for f in ("schema.sql","staff-federated-schema.sql","native-social-schema.sql",
               "native-staff-enrollment-schema.sql","native-staff-invitation-issuer-schema.sql","native-staff-approval-store.sql")),
               "CREATE SCHEMA nextos_native; REVOKE ALL ON SCHEMA nextos_native FROM PUBLIC;",
               *((base / f).read_text() for f in ("native-operational-schema.sql","native-staff-staged-enrollment.sql",
               "native-staff-sealed-sink.sql","native-staff-approval-writer.sql"))]
run("postgres", [f"CREATE DATABASE {db};"])
run(db, definitions)
run(db, [f"""
DO $$ BEGIN
 IF current_setting('server_version_num')::integer NOT BETWEEN 160000 AND 169999 OR current_database()<>'{db}'
 THEN RAISE EXCEPTION 'disposable PG16 QA required'; END IF;
END $$;
""",f"""
REVOKE TEMPORARY ON DATABASE {db} FROM PUBLIC;
CREATE ROLE nextos_app_staff_approval_writer LOGIN NOINHERIT;
CREATE ROLE nextos_staff_recipient_fixture LOGIN NOINHERIT;
CREATE ROLE qa_approval_no_grant LOGIN NOINHERIT;
GRANT USAGE ON SCHEMA nextos_staff_approval TO nextos_app_staff_approval_writer,qa_approval_no_grant;
GRANT EXECUTE ON FUNCTION nextos_staff_approval.record_device_verified_once(jsonb) TO nextos_app_staff_approval_writer;
GRANT USAGE ON SCHEMA nextos_staff_packet TO nextos_staff_recipient_fixture;
GRANT EXECUTE ON FUNCTION nextos_staff_packet.take_once(uuid) TO nextos_staff_recipient_fixture;
""","""
DO $$ BEGIN
 IF has_function_privilege('qa_approval_no_grant','nextos_staff_approval.record_device_verified_once(jsonb)','EXECUTE')
 OR has_function_privilege('nextos_app_staff_approval_writer','nextos_staff_approval.claim_delivery(text,text,text,text,bigint,uuid)','EXECUTE')
 OR has_table_privilege('nextos_app_staff_approval_writer','nextos_staff_approval.recipient_verified_channel','INSERT')
 OR has_table_privilege('nextos_app_staff_approval_writer','nextos_staff_approval.approval','INSERT')
 THEN RAISE EXCEPTION 'broad writer capability present'; END IF;
END $$;
""","""
INSERT INTO nextos_auth.identity(id,email) VALUES('fixture-person','person@example.invalid');
INSERT INTO nextos_auth.membership(identity_id,company_id,role) VALUES('fixture-person','fixture-company','operations');
INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
 VALUES('fixture-company','{"id":"fixture-company","status":"ativa","arquivado":false}',true);
INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload)
 VALUES('fixture-company','fixture-person','fixture-profile',
  '{"id":"fixture-profile","user_id":"fixture-person","empresa_id":"fixture-company","papel":"producao","status":"ativo",
    "arquivado":false,"email_normalizado":"person@example.invalid","modulos_habilitados":["roteiros"],"categorias_responsabilidade":["roteiros"]}');
INSERT INTO nextos_staff_packet.recipient_scope(recipient_ref,login_oid,login_name,enabled)
 SELECT repeat('p',43),oid,rolname,true FROM pg_roles WHERE rolname='nextos_staff_recipient_fixture';
INSERT INTO nextos_staff_approval.recipient_operator_review
 (review_ref,review_version,company_id,identity_id,profile_id,role,google_issuer,google_audience_sha256,google_subject_sha256,
  credential_version,profile_sha256,company_sha256,recipient_ref,login_oid,login_name,expires_at)
 SELECT repeat(v.mark,25),repeat('v',25),m.company_id,i.id,p.profile_id,'producao','https://accounts.google.com',
  repeat('a',64),encode(sha256(convert_to('fixture-reviewed-subject','UTF8')),'hex'),i.credential_version,
  encode(sha256(convert_to(p.payload::text,'UTF8')),'hex'),encode(sha256(convert_to(c.payload::text,'UTF8')),'hex'),
  r.recipient_ref,r.login_oid,r.login_name,clock_timestamp()+interval '20 minutes'
 FROM (VALUES ('g'),('d'),('x'),('f')) v(mark)
 CROSS JOIN nextos_auth.identity i JOIN nextos_auth.membership m ON m.identity_id=i.id
 JOIN nextos_native.operational_profile p ON p.identity_id=i.id AND p.company_id=m.company_id
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id
 CROSS JOIN nextos_staff_packet.recipient_scope r
 WHERE i.id='fixture-person';
INSERT INTO nextos_staff_approval.recipient_verified_channel
 (channel_ref,review_ref,review_version,google_issuer,google_audience_sha256,google_subject_sha256,purpose,authenticated_at,expires_at)
 SELECT repeat(substr(r.review_ref,1,1),43),r.review_ref,r.review_version,r.google_issuer,r.google_audience_sha256,
  CASE WHEN r.review_ref=repeat('x',25) THEN repeat('0',64) ELSE r.google_subject_sha256 END,
  'private_recipient_enrollment',clock_timestamp(),clock_timestamp()+interval '3 minutes'
 FROM nextos_staff_approval.recipient_operator_review r WHERE r.review_ref<>repeat('f',25);
"""])

def form(mark="g", **overrides):
    body = {"approvalRef":mark * 25,"reviewVersion":"v" * 25, "identity":"fixture-person",
            "company":"fixture-company","profile":"fixture-profile","role":"producao","recipientRef":"p" * 43,
            "recipientRole":"nextos_staff_recipient_fixture","channelRef":mark * 43,
            "challengeId":"930f889c-4c6a-4b93-9b59-7e78ab97b770",**overrides}
    return (f"'{json.dumps(body)}'::jsonb || jsonb_build_object('expiresAtMs',"
            "floor(extract(epoch FROM clock_timestamp())*1000)::bigint+100000)")

def writer_attempt(effect, expression):
    return [f"""SET SESSION AUTHORIZATION nextos_app_staff_approval_writer;""",
      f"""DO $$ BEGIN IF nextos_staff_approval.record_device_verified_once({expression}) IS DISTINCT FROM {effect}
      THEN RAISE EXCEPTION 'unexpected writer result'; END IF; END $$;""","RESET SESSION AUTHORIZATION;"]

run(db, ["GRANT EXECUTE ON FUNCTION nextos_staff_approval.record_device_verified_once(jsonb) TO qa_approval_no_grant;"])
run(db, [
 "SET SESSION AUTHORIZATION qa_approval_no_grant;",
 f"DO $$ BEGIN IF nextos_staff_approval.record_device_verified_once({form()}) THEN RAISE EXCEPTION 'wrong role wrote a valid approval'; END IF; END $$;",
])
run(db, [
 "REVOKE EXECUTE ON FUNCTION nextos_staff_approval.record_device_verified_once(jsonb) FROM qa_approval_no_grant;",
 "UPDATE nextos_staff_packet.recipient_scope SET enabled=false;",
])
run(db, writer_attempt("false",form()))
run(db, ["UPDATE nextos_staff_packet.recipient_scope SET enabled=true;"])
checks=[]
for rejected in (form("f"),form("x"),form(recipientRole="nextos_staff_recipient_substituted"),
                 form(reviewVersion="r"*25),form(profile="other"),form(company="another"),
                 form(identity="someone-else"),form(role="admin"),form(channelRef="d"*43)):
    checks += writer_attempt("false",rejected)
checks += writer_attempt("true",form())
checks += writer_attempt("false",form())
checks += writer_attempt("false",form("d"))  # same challenge, other approved record: rollback later writes
run(db, checks)
run(db, ["""
DO $$
DECLARE
 ref text:=repeat('g',25);
 expiry bigint;
 key text:=repeat('9',64);
 receipt uuid:=gen_random_uuid();
BEGIN
 IF (SELECT count(*) FROM nextos_staff_approval.approval)<>1
 OR (SELECT count(*) FROM nextos_auth.google_staff_staging_gate)<>1
 OR (SELECT count(*) FROM nextos_staff_approval.recipient_attestation)<>1
 OR EXISTS(SELECT 1 FROM nextos_auth.identity WHERE enabled)
 THEN RAISE EXCEPTION 'approval atomicity or isolation failed'; END IF;
 IF nextos_auth.issue_staged_google_staff_invitation('fixture-person','fixture-company',key,receipt,ref) IS NULL
 THEN RAISE EXCEPTION 'new durable approval did not compose with staged issuer'; END IF;
 SELECT expires_ms INTO expiry FROM nextos_staff_approval.approval WHERE approval_ref=ref;
 IF NOT nextos_staff_approval.claim_delivery(ref,'fixture-person','fixture-company',repeat('p',43),expiry,receipt)
 THEN RAISE EXCEPTION 'claim did not observe durable approval'; END IF;
 IF nextos_auth.redeem_google_staff_invitation(key,'fixture-company','https://accounts.google.com','other-google-subject','person@example.invalid')
 OR EXISTS(SELECT 1 FROM nextos_auth.identity WHERE enabled)
 THEN RAISE EXCEPTION 'a different Google subject was accepted for the same email'; END IF;
 IF NOT nextos_auth.redeem_google_staff_invitation(key,'fixture-company','https://accounts.google.com','fixture-reviewed-subject','person@example.invalid')
 THEN RAISE EXCEPTION 'exact stable-subject redemption failed'; END IF;
 IF NOT EXISTS (SELECT 1 FROM nextos_auth.identity WHERE id='fixture-person' AND enabled)
 OR NOT EXISTS (SELECT 1 FROM nextos_auth.federated_identity WHERE identity_id='fixture-person' AND subject='fixture-reviewed-subject')
 THEN RAISE EXCEPTION 'account or binding incomplete'; END IF;
END $$;
"""])
print("NEXTOS_STAFF_APPROVAL_WRITER_PG16_SINGLE_OK: restricted role, exact stable subject, tenant/role mismatch, one-time approval, rollback, issuer/claim/redemption compatibility")
