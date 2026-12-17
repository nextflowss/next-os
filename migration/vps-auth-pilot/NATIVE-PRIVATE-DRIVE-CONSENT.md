# Private runtime: Drive consent QA only

Baseline `76720e0` contains the existing Drive consent handler, but
`run-native-private.mjs` cannot construct its dedicated state/vault
capabilities. This patch connects that handler only when `driveConsent: true`
is supplied in the protected server settings for a `nextos_migration_*`
database. The option is absent by default, rejected for the regular database,
and incompatible with `salesSandbox`. Continue to use the exact, distinct
`https://nextflowss.com/oauth/google/callback` Google Drive redirect. Staff
login and its callback, the public readiness gate, worker configuration,
Base44 resources and portal files are unchanged.

On a disposable database only, apply existing
`native-drive-consent-state.sql` and `native-drive-consent-vault.sql` in that
order after the native staff schema. Provision separate `LOGIN NOINHERIT`
roles `nextos_app_drive_consent_state` and `nextos_app_drive_consent_vault`,
with no owners, elevated options, memberships, outside schema grants or DDL
rights. Review explicit `CONNECT` to that database and the following
capabilities for those roles. Do not grant table access to the vault or use
the roles for Google staff login, app, portal or workers.

```sql
GRANT USAGE ON SCHEMA nextos_drive_consent
  TO nextos_app_drive_consent_state, nextos_app_drive_consent_vault;
GRANT SELECT (flow_hash,browser_hash,company_id,actor_id,session_ref,expires_at,verifier_cipher,target,code_cipher),
      INSERT (flow_hash,browser_hash,company_id,actor_id,session_ref,expires_at,verifier_cipher,target),
      UPDATE (flow_hash,browser_hash,session_ref,expires_at,verifier_cipher,target,code_cipher)
  ON nextos_drive_consent.flow TO nextos_app_drive_consent_state;
GRANT DELETE ON nextos_drive_consent.flow TO nextos_app_drive_consent_state;
GRANT EXECUTE ON FUNCTION nextos_drive_consent.authorized_target(text,text),
  nextos_drive_consent.stage_pending(text,text,text,text,text,text,bytea,bytea,bytea)
  TO nextos_app_drive_consent_vault;
```

Security files via the existing reviewed private systemd credential
convention: `db-drive_consent_state`, `db-drive_consent_vault`,
`key-drive-consent-state`, `key-drive-consent-vault` hold separately
generated 32-byte hex secrets; `google-drive` contains only the OAuth Drive
`clientId` and `clientSecret`, distinct from the login OAuth client. Files
are not created or mounted by this patch; do not log their values. A manual
`--check` validates setup without contacting Google, inserting state, or
activating any gate. No QA server should be reachable via the public proxy.

Regression: targeted private-runtime and Drive consent suites verify
disabled callback remains closed, an opted-in callback rejects absent
browser state, shared credentials and unexpected ACL results fail closed,
and `/health/ready` remains 503. The route stages a pending encrypted
credential only after the original tenant/admin checks. Real PostgreSQL
role verification and a controlled canonical browser/provider validation
must pass separately; no consent was requested, no credential promoted,
and no Drive/Calendar worker enrolled or enabled. To revert, leave the
feature off or revert this candidate change in isolation; keep existing
state and never delete already staged credentials as a rollback shortcut.

## PostgreSQL 16.16 verification

The real database catalog must resolve the deposit routine with six text
arguments and three byte arrays. An isolated PostgreSQL 16.16 check proved
that the previous five-text signature was absent, both dedicated roles pass
with the corrected signature, and excess vault table access is refused.
The full runtime and provider callback still require separate verification.
Before worker activation, check the Drive OAuth project's audience and
publishing status and validate a server-side token refresh. A Google External
project in Testing with Drive scope issues seven-day refresh tokens.

## Check-only operator handoff (isolated candidate)

Pending envelopes now authenticate the exact company, credential reference,
actor, Google permission identity, root folder and OAuth client in AES-GCM
associated data. The database storage format remains version 1; the new
associated-data context intentionally rejects earlier, incompletely bound
candidate deposits. Preserve any old encrypted row for review instead of
upgrading, deleting, or substituting a root based on a current gate. Obtain
a new controlled consent only after that separate review; no production
deposits or approvals are inferred.

The check-only helper receives an independently approved current target and
the real isolated database name observed by the private operator. Gather at
most one pending row on that database and project only company_id,
credential_ref, actor_id, version, nonce, auth_tag and cipher. Keep the
existing vault permissions: do not grant a reader to API/worker roles and
do not move the row or key out of the protected operator environment.
The helper authenticates the envelope, returns only a fixed status and has
no database, network, transport or credential export capability. It does
not independently attest whose account it is, check Google publication
status, mint a new token, grant access or promote a credential.

A separately designed promotion must atomically lock/recheck the current
tenant and eligible admin, consent and worker gates, credential reference
and canonical root, then verify provider refresh and identity/root access
under the approved Drive OAuth client. Activation needs a separately
authorized, auditable worker credential handoff; never expose the pending
secret or give existing runtime roles a direct table reader. No loader,
operational resolver, endpoint, worker or systemd unit is changed here.
