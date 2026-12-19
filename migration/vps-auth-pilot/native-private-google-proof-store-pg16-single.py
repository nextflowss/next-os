"""New proof-only store smoke. No real users, secrets, network or app database."""
from pathlib import Path
import os
import re
import subprocess
import sys

data = os.getenv("QA_DATA", "")
if not re.fullmatch(r"/tmp/nextos-proof-single\.[A-Za-z0-9]+/db", data):
    raise RuntimeError("Fresh temporary PG16 data directory required")

def run(db, *blocks):
    sql = "\n\n".join("\n".join(line for line in block.splitlines() if line.strip()) for block in blocks)+"\n\n"
    p = subprocess.run([sys.argv[1],"--single","-j","-D",data,db],input=sql,
                       text=True,capture_output=True,check=False)
    if p.returncode or re.search(r"ERROR:|FATAL:|PANIC:",p.stderr):
        raise RuntimeError(p.stderr)

db="nextos_proof_qa"
run("postgres",f"CREATE DATABASE {db};")
run(db,Path(__file__).with_name("native-private-google-proof-store.sql").read_text(),"""
DO $$ BEGIN
 IF current_setting('server_version_num')::integer NOT BETWEEN 160000 AND 169999
 THEN RAISE EXCEPTION 'PG16 required'; END IF;
END $$;
CREATE ROLE nextos_app_private_proof LOGIN NOINHERIT;
CREATE ROLE qa_proof_wrong LOGIN NOINHERIT;
GRANT USAGE ON SCHEMA nextos_private_proof TO nextos_app_private_proof,qa_proof_wrong;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA nextos_private_proof TO nextos_app_private_proof,qa_proof_wrong;
INSERT INTO nextos_private_proof.ceremony(channel_ref,review_ref,pair_digest,created_at,pair_expires_at)
 VALUES (repeat('x',43),repeat('R',24),repeat('a',64),clock_timestamp(),clock_timestamp()+interval '2 minutes'),
 (repeat('y',43),repeat('S',24),repeat('b',64),clock_timestamp()-interval '5 minutes',clock_timestamp()-interval '1 minute'),
 (repeat('z',43),repeat('T',24),repeat('e',64),clock_timestamp(),clock_timestamp()+interval '2 minutes');
UPDATE nextos_private_proof.ceremony SET revoked_at=clock_timestamp() WHERE channel_ref=repeat('z',43);
SET SESSION AUTHORIZATION qa_proof_wrong;
DO $$ BEGIN
 IF nextos_private_proof.claim_pair(repeat('a',64),repeat('p',64)) THEN RAISE EXCEPTION 'wrong role accepted'; END IF;
END $$;
RESET SESSION AUTHORIZATION;
""", """
SET SESSION AUTHORIZATION nextos_app_private_proof;
DO $$ BEGIN
 IF has_table_privilege(current_user,'nextos_private_proof.ceremony','SELECT,INSERT,UPDATE,DELETE')
 THEN RAISE EXCEPTION 'direct table privileges'; END IF;
 IF nextos_private_proof.claim_pair(repeat('b',64),repeat('c',64)) OR nextos_private_proof.claim_pair(repeat('e',64),repeat('c',64))
 THEN RAISE EXCEPTION 'expired or revoked pair accepted'; END IF;
 IF NOT nextos_private_proof.claim_pair(repeat('a',64),repeat('c',64))
 OR nextos_private_proof.claim_pair(repeat('a',64),repeat('d',64))
 OR (SELECT count(*) FROM nextos_private_proof.resolve_session(repeat('c',64)))<>1
 THEN RAISE EXCEPTION 'pair could not be claimed exactly once'; END IF;
 IF NOT nextos_private_proof.start_oauth(repeat('1',64),repeat('2',64),repeat('3',64),repeat('V',43))
 OR (SELECT count(*) FROM nextos_private_proof.consume_oauth(repeat('1',64),repeat('4',64)))<>0
 OR (SELECT count(*) FROM nextos_private_proof.consume_oauth(repeat('1',64),repeat('2',64)))<>1
 OR (SELECT count(*) FROM nextos_private_proof.consume_oauth(repeat('1',64),repeat('2',64)))<>0
 THEN RAISE EXCEPTION 'browser state not isolated or replayable'; END IF;
 IF NOT nextos_private_proof.record_subject_once(repeat('x',43),repeat('7',64))
 OR nextos_private_proof.record_subject_once(repeat('x',43),repeat('8',64))
 OR (SELECT count(*) FROM nextos_private_proof.resolve_session(repeat('c',64)))<>0
 THEN RAISE EXCEPTION 'receipt not one-use or session remained open'; END IF;
END $$;
""")
run(db, """
DO $$ BEGIN
 IF (SELECT count(*) FROM nextos_private_proof.ceremony WHERE proven_at IS NOT NULL AND subject_digest=repeat('7',64))<>1
 THEN RAISE EXCEPTION 'expected one committed receipt'; END IF;
END $$;
""")
print("PRIVATE_GOOGLE_PROOF_PG16_OK: isolated, role-scoped, one-use pairing, browser state and receipt")
