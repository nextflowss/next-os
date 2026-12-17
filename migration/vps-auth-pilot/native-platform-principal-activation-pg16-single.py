"""QA only, no network. Use the PG16 binary and QA_DATA of a fresh fixture."""
from pathlib import Path
import os
import re
import subprocess
import sys

base = Path(__file__).resolve().parent
data = os.getenv("QA_DATA", "")
if not re.fullmatch(r"/tmp/nextos-principal-single\.[A-Za-z0-9]+/db", data):
    raise RuntimeError("Fresh QA-only PG16 data directory required")

def run(database, statements):
    sql = "\n\n".join("\n".join(x for x in s.splitlines() if x.strip()) for s in statements) + "\n\n"
    result = subprocess.run([sys.argv[1], "--single", "-j", "-D", data, database],
                            input=sql, text=True, capture_output=True, check=False)
    if result.returncode or re.search(r"ERROR:|FATAL:|PANIC:", result.stderr):
        raise RuntimeError(next((line for line in result.stderr.splitlines()
                                 if re.search(r"ERROR:|FATAL:|PANIC:", line)), "PG16 QA failed"))
    return result.stdout

old_db = "nextos_migration_principal_qa"
new_db = "nextos_migration_principal_activation_qa"
run("postgres", [f"CREATE DATABASE {old_db};", f"CREATE DATABASE {new_db};"])
schemas = [(base / f).read_text() for f in ("schema.sql", "staff-federated-schema.sql", "native-social-schema.sql")]
schemas += ["CREATE SCHEMA nextos_native; REVOKE ALL ON SCHEMA nextos_native FROM PUBLIC;"]
schemas += [(base / f).read_text() for f in ("native-operational-schema.sql", "native-platform-principal.sql",
                                            "native-platform-principal-activation.sql")]
old_test = "\n".join(x for x in (base / "native-platform-principal.qa.sql").read_text().splitlines()
                     if not x.startswith("\\set"))
run(old_db, [*schemas, old_test])
run(new_db, [*schemas, (base / "native-platform-principal-activation.qa.sql").read_text(), """
CREATE ROLE qa_activation_untrusted NOLOGIN;
DO $qa$ BEGIN
IF has_function_privilege('qa_activation_untrusted','nextos_platform.activate_reviewed_google_principal(uuid,text)','EXECUTE')
OR has_function_privilege('qa_activation_untrusted','nextos_platform.issue_google_principal_session(uuid,text,text,text,timestamptz)','EXECUTE')
OR has_table_privilege('qa_activation_untrusted','nextos_platform.principal_activation_gate','INSERT')
THEN RAISE EXCEPTION 'principal scope granted by default'; END IF;
END $qa$;
"""])
print("NEXTOS_PRINCIPAL_ACTIVATION_PG16_SINGLE_OK: legacy, no default privileges, exact approval, scope isolation, normal fallback denial, expiry, revocation, and rollback")
