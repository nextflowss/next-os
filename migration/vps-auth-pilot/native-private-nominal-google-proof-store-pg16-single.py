"""Real PG16 proof-only single-user QA. No network, customer data or shared DB."""
from pathlib import Path
import os
import re
import subprocess
import sys

data = os.getenv("QA_DATA", "")
if not re.fullmatch(r"/tmp/nextos-nominal-proof-store\.[A-Za-z0-9]+/db", data):
    raise RuntimeError("Fresh temporary PG16 data directory required")

def run(db, *blocks):
    sql = "\n\n".join("\n".join(line for line in block.splitlines() if line.strip()) for block in blocks)+"\n\n"
    p = subprocess.run([sys.argv[1],"--single","-j","-D",data,db],input=sql,
                       text=True,capture_output=True,check=False)
    if p.returncode or re.search(r"ERROR:|FATAL:|PANIC:",p.stderr):
        raise RuntimeError(p.stderr)

base = Path(__file__).resolve().parent
db = "nextos_proof_nominal_qa"
run("postgres",f"CREATE DATABASE {db};")
run(db,*( (base/f).read_text() for f in
  ("native-private-google-proof-store.sql","native-private-nominal-google-proof-store.sql")), """
DO $$ BEGIN
 IF current_setting('server_version_num')::integer NOT BETWEEN 160000 AND 169999
 THEN RAISE EXCEPTION 'PG16 required'; END IF;
END $$;
CREATE ROLE nextos_app_private_proof LOGIN NOINHERIT;
CREATE ROLE qa_wrong_proof_role LOGIN NOINHERIT;
REVOKE ALL ON DATABASE nextos_proof_nominal_qa FROM PUBLIC;
GRANT CONNECT ON DATABASE nextos_proof_nominal_qa TO nextos_app_private_proof;
GRANT USAGE ON SCHEMA nextos_private_proof TO nextos_app_private_proof,qa_wrong_proof_role;
GRANT EXECUTE ON FUNCTION nextos_private_proof.claim_pair(text,text),nextos_private_proof.resolve_session(text),
 nextos_private_proof.start_oauth(text,text,text,text),nextos_private_proof.consume_oauth(text,text),
 nextos_private_proof.resolve_nominal_review(text),nextos_private_proof.record_nominal_subject_once(text,text,text,boolean)
 TO nextos_app_private_proof;
-- A wrong role with the SQL functions alone must still have no proof authority.
GRANT EXECUTE ON FUNCTION nextos_private_proof.resolve_nominal_review(text),
 nextos_private_proof.record_nominal_subject_once(text,text,text,boolean) TO qa_wrong_proof_role;
DO $$ DECLARE t timestamptz:=clock_timestamp(); BEGIN
 INSERT INTO nextos_private_proof.ceremony(channel_ref,review_ref,pair_digest,bearer_digest,created_at,
  pair_expires_at,paired_at,expires_at,nominal_review,revoked_at)
 VALUES(repeat('a',43),repeat('A',43),repeat('a',64),repeat('1',64),t-interval '2 min',t+interval '2 min',t,t+interval '5 min',true,NULL),
       (repeat('b',43),repeat('B',43),repeat('b',64),repeat('2',64),t-interval '2 min',t+interval '2 min',t,t+interval '5 min',true,t),
       (repeat('c',43),repeat('C',43),repeat('c',64),repeat('3',64),t-interval '8 min',t-interval '4 min',t-interval '7 min',t-interval '2 min',true,NULL),
       (repeat('d',43),repeat('D',43),repeat('d',64),NULL,t-interval '1 min',t+interval '2 min',NULL,NULL,true,NULL),
       (repeat('e',43),repeat('E',27),repeat('e',64),repeat('4',64),t-interval '2 min',t+interval '2 min',t,t+interval '5 min',false,NULL);
 -- Even a legacy proof call cannot complete a nominal row without the match.
 BEGIN
  UPDATE nextos_private_proof.ceremony SET proven_at=t,subject_digest=repeat('7',64) WHERE channel_ref=repeat('a',43);
  RAISE EXCEPTION 'nominal proof lacked a true match';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
END $$;
""")
run(db,"SET SESSION AUTHORIZATION qa_wrong_proof_role;", """
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM nextos_private_proof.resolve_nominal_review(repeat('a',43)))
 OR nextos_private_proof.record_nominal_subject_once(repeat('a',43),repeat('A',43),repeat('7',64),true)
 THEN RAISE EXCEPTION 'wrong role received nominal proof authority'; END IF;
END $$;
""")
run(db,"SET SESSION AUTHORIZATION nextos_app_private_proof;", """
DO $$ BEGIN
 IF has_table_privilege(current_user,'nextos_private_proof.ceremony','SELECT,INSERT,UPDATE,DELETE')
 OR has_function_privilege(current_user,'nextos_private_proof.record_subject_once(text,text)','EXECUTE')
 OR has_database_privilege(current_user,current_database(),'CREATE,TEMP')
 THEN RAISE EXCEPTION 'proof runtime received excessive privilege'; END IF;
 IF (SELECT review_ref FROM nextos_private_proof.resolve_nominal_review(repeat('a',43))) IS DISTINCT FROM repeat('A',43)
 OR EXISTS(SELECT 1 FROM (VALUES ('b'),('c'),('d'),('e')) AS bad(c),
 LATERAL nextos_private_proof.resolve_nominal_review(repeat(bad.c,43)))
 THEN RAISE EXCEPTION 'wrong nominal review resolved'; END IF;
 IF nextos_private_proof.record_nominal_subject_once(repeat('a',43),repeat('B',43),repeat('7',64),true)
 OR nextos_private_proof.record_nominal_subject_once(repeat('b',43),repeat('B',43),repeat('7',64),true)
 OR nextos_private_proof.record_nominal_subject_once(repeat('c',43),repeat('C',43),repeat('7',64),true)
 OR nextos_private_proof.record_nominal_subject_once(repeat('d',43),repeat('D',43),repeat('7',64),true)
 OR nextos_private_proof.record_nominal_subject_once(repeat('a',43),repeat('A',43),repeat('7',64),false)
 THEN RAISE EXCEPTION 'invalid receipt accepted'; END IF;
END $$;
""","BEGIN;", """
DO $$ BEGIN
 IF NOT nextos_private_proof.record_nominal_subject_once(repeat('a',43),repeat('A',43),repeat('7',64),true)
 THEN RAISE EXCEPTION 'qualified receipt not recorded in transaction'; END IF;
END $$;
""","ROLLBACK;", """
DO $$ BEGIN
 IF NOT nextos_private_proof.record_nominal_subject_once(repeat('a',43),repeat('A',43),repeat('8',64),true)
 OR nextos_private_proof.record_nominal_subject_once(repeat('a',43),repeat('A',43),repeat('9',64),true)
 OR EXISTS(SELECT 1 FROM nextos_private_proof.resolve_session(repeat('1',64)))
 THEN RAISE EXCEPTION 'wrong receipt consumption or rollback'; END IF;
END $$;
""")
run(db,"""
DO $$ BEGIN
 IF (SELECT count(*) FROM nextos_private_proof.ceremony WHERE proven_at IS NOT NULL AND
  subject_digest=repeat('8',64) AND nominal_address_matched IS TRUE)<>1
 OR EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='nextos_private_proof'
  AND table_name='ceremony' AND column_name LIKE '%email%')
 THEN RAISE EXCEPTION 'unexpected persisted evidence'; END IF;
END $$;
""")
print("PRIVATE_NOMINAL_PROOF_PG16_OK: least privilege, exact review, expiry, revocation, rollback, single receipt")
