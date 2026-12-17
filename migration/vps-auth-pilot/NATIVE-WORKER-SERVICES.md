# Native worker service setup — candidate only

Baseline 25deb03: 600 legacy, 84 native tests, original operational
read/reload browser checks and cycle Drive queue approved in isolated QA.

The separate maintenance and Drive roles have column-specific write grants
and no permissions to activate gates, read password hashes, delete records,
or change company payloads. Inert false-only marker columns support
PostgreSQL row locking without granting readiness updates. The application
adapter still enforces tenant and resource boundaries; this is not full
database RLS or protection against a compromised worker with arbitrary SQL.

Two one-shot systemd services and timers invoke bounded ticks. Maintenance
enqueues at the original 10:05 America/Sao_Paulo boundary, with persisted
jobs and bounded retries; Drive processes the separately approved queue.
The worker CLI refuses root, non-loopback database, owner/superuser or
privileged roles and insecure credential files. It reads only systemd
credentials, never secrets in command arguments or Git. Drive refresh uses
a fixed Google OAuth endpoint and an explicit company/ref mapping.
Token refresh and provider calls are not real-account validated by CI.
A rotated refresh credential is held for administrative review rather
than silently discarded. No new dependency manifest: use the previously
approved pg driver (8.16.3) in the installed runtime, Node 24.

## Operator handoff — do not execute before full data reconciliation

1. Verify the approved commit and fresh isolated target. Apply the reviewed
   existing schemas in order, including native-cycle-drive-schema.sql.
   Provision two dedicated LOGIN roles nextos_scheduler and
   nextos_drive_worker, without superuser, owner, elevated memberships or
   BYPASSRLS, using local secret management. Apply
   native-worker-role-grants.sql once to that target. Do not run CREATE
   TABLE migration scripts against the live database.
2. Create separate unprivileged system users nextos-maint and nextos-drive.
   Check that the reviewed code and Node/pg are available in /opt/nextos/app.
   Store connection URIs for the respective roles in private files
   /etc/nextos/worker/maintenance-db-uri and drive-db-uri; database must be
   private; use the Unix socket below for Compose. Prepare google-credentials.json as a
   protected JSON array of explicit companyId, credentialRef, clientId,
   clientSecret, refreshToken objects; never paste or commit real values.
   Restrict provider scopes and reconcile the roots and existing ACLs.
3. Review service hardening and paths on the actual host. Copy the four
   systemd templates only after review. The timers are deliberately not
   enabled by this change. To run configuration-only checks in the service
   environment, temporarily use the --check argument; it checks file/DB-role
   boundaries without enqueueing, refreshing credentials or calling Google.
   Restore --run only after approval.
4. After verifying complete source counts, identity links and integrations,
   explicitly approve company-specific readiness gates and perform one
   supervised run with synthetic data and a dedicated test Drive root.
   Never use real client folders for test writes. Confirm audit/receipts,
   no duplicate folders, private production folder and approved reader links.
   After live reconciliation and the actual deployment acceptance, enable
   nextos-maintenance.timer and nextos-cycle-drive.timer on the VPS.
5. Monitor unit results, durable blocked/retry jobs and provider receipts.
   A blocked job requires review; never reset attempts blindly. Do not
   log tokens, PII or decrypted exports.

Rollback: stop/disable timers first, close gates, preserve jobs and receipts,
review any remotely committed folder reservations before resuming, revert
candidate code if safe. Never delete remote folders or production records
as an automatic rollback. No service installed or activated by this commit,
no real credentials, no provider calls, no DNS changes. Other integrations
and full module mutation/portal parity remain incomplete.

## Calendar service extension (candidate)
Apply native-calendar-source-schema.sql and native-calendar-worker-grants.sql
once, after the Agenda schema, to the reviewed target. Provision a dedicated
non-owner nextos_calendar_worker LOGIN without elevated memberships and an
unprivileged nextos-calendar OS user. The role can read Agenda-only projections
and minimal company readiness plus the Calendar queue; it cannot read raw
operational/company records, read passwords, mutate source records, change job
revisions, enable gates or delete jobs. This service-level role processes all
approved tenant queues; it is not full tenant-level database RLS.

Store the local connection URI in /etc/nextos/worker/calendar-db-uri and a
separate protected Calendar credential array in
/etc/nextos/worker/calendar-google-credentials.json (same five explicit fields
as Drive). Provision refresh tokens with calendar.events or
calendar.events.owned only; do not reuse Drive credentials. If Google omits the
scope in its refresh response, the originally approved credential grant is the
trust boundary. Run configuration checks before provider operations. Review
the local database topology and use the dedicated Unix socket for Compose.
Do not expose PostgreSQL publicly or bypass role checks to force deployment.

Install nextos-calendar.service and nextos-calendar.timer only after approval
of the host configuration. The timer is deliberately inactive in this commit.
Test a separately approved non-primary synthetic calendar; confirm ownership,
retries and create/edit/archive/restore receipts before enabling production
company gates. Rollback: disable the timer, close gates, preserve job bindings
and do not automatically delete remote events.

## Private PostgreSQL transport for the dedicated Compose stack

The application continues to use `db:5432` on the internal Compose network.
Host systemd workers instead connect through a PostgreSQL Unix socket. Do not
publish port 5432, attach the database to an egress network, use the Docker
socket, or run the workers as root. No proxy or provider secrets are needed
for the database transport.

* Provision a dedicated host group `nextos-db-socket`. Grant it only to the
  three worker units through `SupplementaryGroups`. Create
  `/run/nextos` root-owned and not writable by services, and
  `/run/nextos/postgres` mode `0710`, owned by the pinned image's actual
  host-mapped postgres UID with group `nextos-db-socket`. Resolve the UID
  from the selected image and the host namespace, not by assuming 999;
  use a boot-time tmpfiles rule (or equivalent) before Compose starts.
  Preserve the image’s original socket directory for its initialization; the additional socket is mounted by the database container only. A missing
  directory fails closed; do not let Docker create a permissive fallback.
* Each protected `db-uri` uses its own role and password. Format only:
  `postgresql://nextos_calendar_worker:<percent-encoded-password>@localhost/nextos?host=%2Frun%2Fnextos%2Fpostgres`.
  The local hostname is a marker; the driver receives the fixed Unix socket
  path, not a TCP host. App credentials and the owner password stay separate.
* The directory controls host access; PostgreSQL must still authenticate local
  sessions with SCRAM. The fresh Compose volume initializes local SCRAM.
  For a restored cluster verify the effective ordered `pg_hba.conf` and
  SCRAM role credentials separately; initialization flags do not modify an
  existing cluster. Verify wrong-password and unrelated-local-user denial,
  absence of a published database port, and all three `--check` role checks
  before testing provider effects or enabling any timer.
* Reversal: leave the new timers off, preserve the database volume, revert
  the socket mount/unit changes together and restore the preceding approved
  runtime. Do not run `compose down -v` on data.

## Manual Google Drive provider check (no writes)

The optional `nextos-drive-provider-check.service` is separate from the worker
and uses no database or timer. Provision only after the native Drive OAuth
consent has been obtained securely. Load the existing private
`google-credentials.json` and a separate 0600 `drive-target.json`
with exactly these fields: `companyId`, `credentialRef`,
`expectedPermissionId` (the Google identity verified independently)
and `rootFolderId` (the reconciled exact Drive folder ID). Never display those
values, provider responses, refresh tokens or app secrets in logs/chat/Git.
A marked root for a different company, an unmarked root, ambiguity, a
public/domain grant, no direct permission to contribute, insufficient or unknown quota, or unexpected Google
identity requires review; the check never changes a root or grants access.
`drive.file` is sufficient for Drive `about.get` and for app-authorized files;
do not widen scopes to force the check. The command emits booleans or a
fixed reason code. It performs OAuth refresh and then only Drive reads. A
successful check does not validate media upload, does not enqueue work and
does not activate the integration. Do not enable a timer for this service.

## Manual Google Calendar provider check (no writes)

`nextos-calendar-provider-check.service` has no database, timer or queue.
Use separately approved Calendar credentials as above and a protected 0600
`calendar-target.json` containing exactly `companyId`, `credentialRef` and
`calendarId`. Enter only the exact pre-approved secondary calendar ID in
`@group.calendar.google.com` format. Never commit these values. The binding
between the calendar and company must be verified independently.

After refreshing the scoped credential, the check issues one Google
[Events: list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)
GET requesting only the collection kind and access role, not event content.
It requires the documented `owner` access role; this role alone does not
verify the Google identity or calendar data ownership. Run the approved
isolated synthetic-event test before enabling real queue gates. A passing
check never writes an event, changes a gate or proves write delivery.
