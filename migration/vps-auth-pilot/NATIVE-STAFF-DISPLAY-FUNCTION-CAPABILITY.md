# Optional staff display-name function boundary (QA only)

The earlier client connected to the auth/native schemas to read the verified
admin scope and append metadata. The existing legacy PUBLIC routine grants
would then also be effective. Do not revoke legacy PUBLIC grants or make
an exception in the old validator. Instead, this additive PostgreSQL 16
candidate places the two display operations in a new callable schema,
without granting the caller access to either legacy schema.

## Tested boundary

* Apply only in a fresh disposable or independent isolated PostgreSQL cluster
  with a nextos_migration_* database. Roles are cluster-wide; matching the
  database name alone does not authorize use on the production cluster. Requires the existing opt-in display projection
  and audit tables. Both newly created roles begin NOLOGIN, NOINHERIT and
  have no privilege to administer identities, sessions or tenant membership.
* The future caller gets only USAGE in nextos_staff_display_api and EXECUTE
  on the two exact functions. It cannot obtain auth/session rows, broad table
  access, or use EXECUTE on a legacy routine without its schema's USAGE.
* The NOLOGIN definer receives the explicit column privileges in the SQL,
  not table-owner, RLS bypass, schema CREATE, DDL or authentication writes.
  Its two fixed bodies use qualified table/helper names and a fixed
  search_path with pg_temp last. Neither body runs dynamic SQL. Creation
  revokes default PUBLIC execute in the same transaction and checks ACL
  entries for unexpected grants before commit.
* Both functions bind the hashed cookie, previously checked actor ID, active
  membership, company and verified canonical profiles. Only a company admin
  with the usuarios module in an active, read-ready company is eligible. The
  target must be active, non-administrative, not archived and in that tenant.
  A pre-existing ordinary staff login does not permit either operation.
* Mutation requires SERIALIZABLE and performs a compare-and-append with a
  paired durable receipt. No signed operational JSON is edited. The receipt
  identifier is the app's existing keyed actor pseudonym; invoke the function
  only from the dedicated process that computes it, not from browser inputs.
  Results are positive revision on success, 0 on stale version and -1 for
  ineligible scope/target. Postgres 40001 remains a stale-write outcome.
* The disposable PostgreSQL fixture includes both otherwise PUBLIC-executable
  legacy functions, asserts that the API role has no schema access to them,
  tests session/actor/module/tenant/readiness/target limits and verifies a
  persisted revision with exactly one event and unchanged signed profile
  digests in a new database process. A forced fixture audit failure confirms
  the second projection does not persist.

## Follow-on runtime candidate: Go/no-go

This candidate leaves the feature **OFF**. If explicitly configured on an
approved isolated environment, the follow-on launcher now uses the API-only
role and protected credential db-staff_display_cap (not db-staff_display).
Do not apply this SQL to the shared VPS or connect the earlier raw-table
launcher to this role.

1. Keep the existing validatedScope and canPerform checks in the ordinary
   operational transaction. Do not construct a new capability from the request
   body. Pass only the already hashed session, verified actor ID, exact
   company/profile selection and app-computed audit reference. SQL rechecks
   current authorization in its own transaction; validate and return the
   committed projection only. An unavailable reader falls back to the original
   roster without controls to write; write errors never invoke a legacy path.
2. Use a distinct least-privilege login and protected service credential only
   after owner/caller grants are reviewed, backed up and available on the
   verified private Unix socket. Match the effective database for both pools.
   Startup verification must cover both roles and membership (including being
   granted to any other role), owned objects, database CREATE/TEMP, exact schema
   USAGE and callable routine OIDs/signatures, no readable/writable objects for
   the caller, typed SQL body definitions against the reviewed artifact and
   enabled, validated reciprocal audit FKs. Reject grants inherited via PUBLIC
   that create effective access; do not modify existing shared ones. Review
   socket peer access and pg_hba restriction to the intended role/database.
3. The synthetic HTTPS test checks JS/SQL policy and Google issuer split
   before/after the scoped edit. Repeat with the real authorized provider and
   existing accounts at the controlled release gate, retaining pending profiles.
   Validate two concurrent DB connections and a rollback after incomplete
   audit. The standalone fixture tests stale revision and atomic failure,
   not multi-client concurrency of these new functions or any OAuth provider.
4. Leave it off unless the separate on-host verification passes; rollback is
   disable flag, remove credential and return to the previous compatible
   artifact, leaving append-only display/audit history and all account state
   intact. This is unrelated to account activation, invites, permissions, roles,
   native readiness, Base44 or release of other modules.
