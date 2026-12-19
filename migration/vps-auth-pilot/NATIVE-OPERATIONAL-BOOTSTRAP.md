# Isolated operational snapshot bootstrap

This package imports exactly 15 named source entities (Empresa, Cliente and
13 operational resources, including both script-evidence entities). It
preserves canonical JSON and derives the three existing read-model tables
from the same source. It requires an independently counted authoritative
JSON export with explicit arrays (including explicit empty arrays) and a
count manifest. Do not synthesize a missing archive flag, tenant or parent
reference. Legacy data with ambiguous links or missing defaults stays held
for review. Project-linked deliverables use the existing verified projection;
cycle-only and standalone deliverables are retained in canonical data.

The importer locks destination tables, refuses active gates or previously
edited canonical rows, inserts only into empty tables and accepts only an
exact replay of existing tables. SQL EXCEPT ALL compares complete JSON and
read-model rows. No destructive update, guessed default, grant, credential
import or activation. Output is counts and fixed issue codes only. No real
data was accessed by the implementation. This is not a complete data migration:
UsuarioAcesso/identity linkage, all contract documents/acceptances, portal
links/PIN reissue, historical EventoSistema, integrations and file contents
still need separate verified reconciliation. Full source counts cannot be
inferred from the earlier partial 35,693-record restore.

## Use by the authorized VPS operator

In the repository checkout, using Node 24 and the existing pg driver, first
produce/export the 15 named arrays and an independently obtained count map.
Keep decrypted exports in a private temporary directory outside Git and
the workspace. Never upload or paste the decrypted source or connection URI
into chat.

    node migration/vps-auth-pilot/native-operational-bootstrap-cli.mjs --check /private/operational.json /private/counts.json

If the check is blocked, reconcile the source with the authoritative export
rather than inventing data. If it is ready, apply the reviewed schemas in a
fresh isolated PostgreSQL 16 database named nextos_migration_<name>, with all
gates disabled, no public network access and a dedicated owner connection.
The CLI permits only a loopback database with that prefix and a private
0600 URI file.

    node migration/vps-auth-pilot/native-operational-bootstrap-cli.mjs --apply-isolated /private/operational.json /private/counts.json /private/isolated-db-uri

Confirm the independently read destination counts and the exact comparison;
do not treat a successful bootstrap as the complete publication. Retain
the encrypted backup and securely manage the temporary decrypted files.
No production action, DNS or credentials here. Rollback candidate code;
any imported isolated database must remain separately reviewed.

## Compare one tenant without importing or enabling access

On the private host, use a dedicated SELECT-only role (not the runtime roles
or database owner) with access to the six comparison tables. The private
scope file contains only the independently reconciled company ID, as JSON
`{"companyId":"<reviewed company ID>"}`. All four input files must be private.

    node migration/vps-auth-pilot/native-operational-bootstrap-cli.mjs --compare-read-only /private/operational.json /private/counts.json /private/read-only-db-uri /private/company-scope.json

This checks exact JSON and read-model rows, not just counts or IDs, in one
read-only PostgreSQL snapshot. Counts and fixed issue codes are the only
output. A changed payload counts as one missing and one extra row. Replay
from a current independent source and reconcile intentional changes rather
than overwriting them. A clean result is not approval to set `read_ready`:
review company policy and identity/permission parity, historical document and
portal entitlement reconciliation, and live runtime availability separately.
The tool has no activation, role grants, change to DNS or writes to source.
