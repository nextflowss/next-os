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
   private and loopback-accessible. Prepare google-credentials.json as a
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
