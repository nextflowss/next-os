# Private durable first-access envelopes (candidate)

This optional transport stores only the existing sealed envelope, metadata,
and a take-once tombstone. It neither provisions staff nor grants app access.
It does not add an HTTP route or change readiness. It uses the exact claimed
approval receipt and corresponding unconsumed invite already written by the
isolated protected enrollment flow. Write comes **after** the approval claim.
Each take rechecks recipient, approval and invitation revocation and expiry;
a persisted take blanks the packet while retaining its receipt to deny replay.

## Trust boundary

This is for an isolated `nextos_migration_…` database, after the approval
and invitation issuer migrations. The migration grants nothing to callers.
The authorized operator must:

- Maintain a separate least-privilege writer login named
  `nextos_app_staff_packet_writer` (not the invite issuer and not the approval
  or OIDC callback connection), and one separate recipient login per human with
  name `nextos_staff_recipient_<reviewed suffix>`. Roles have LOGIN, NOINHERIT,
  no elevated flags or memberships, no schema/table access beyond the needed
  function, and no CREATE/TEMP. Do not reuse a shared recipient role.
- Verify recipient device/key possession independently, review the exact
  fingerprint bound in the approval store, and register the exact login role
  name and OID with that fingerprint in `nextos_staff_packet.recipient_scope`.
  It starts disabled. Use a private, authenticated channel to hand that one
  person their PG capability, receipt and ciphertext opener without exposing
  PostgreSQL or recording keys/credentials in logs. The sink does not supply a
  login, channel, recipient device, nor credential provisioning.
- Grant each role schema USAGE only in this schema and EXECUTE on just its
  operation: writer on `put_once(jsonb)`, recipient on `take_once(uuid)`.
  Never grant table access or permission to edit scope to either role.
  Keep database access private, verification and revocation user-scoped, and
  query parameter logging disabled on these pools. The deployment must verify
  these permissions, TLS, receipts and role constraints before even a
  one-user trial. Do not apply this to a live database.

Use `openPrivateStaffPacketWriter({pool,database})` as the existing sealed
delivery adapter's `privateSink`. Only the encrypted packet has access to
it; no plaintext or key should be passed to this pool. A uniquely bound and
authenticated recipient then optionally uses
`openPrivateStaffPacketRecipient({pool,database,role}).takeOnce(receipt)`.
Use separate pools and explicit transactions. Adapters do not report success
until COMMIT is confirmed with synchronous commit enabled; a lost response
can mean the action committed anyway. A lost take response must not be retried
for another copy; revoke/reissue through the approved operator. Keep role
bindings and outstanding receipts until reconciled or revoked. A take-once
packet is separate from the server's one-time invite redemption.

Disable the binding and revoke outstanding approval/invite before removing
client access. Roll back by disconnecting the adapter and revoking EXECUTE
(which leaves receipts and evidence intact). Do not blindly delete rows or
repeat issuance to retry an ambiguous commit. Plan encrypted storage/backups
and a reviewed retention window for expired, never-taken ciphertext. This
migration does not schedule cleanup or permit any responder to read those rows.

PGlite tests exercise database constraints, role switching, data-dir reopen and
COMMIT confirmation. A local PostgreSQL 16 single-user smoke verifies separate
role scopes, persisted write/take, erasure and replay denial. Neither proves
real transport, multi-connection races, Google login, or VPS readiness.
