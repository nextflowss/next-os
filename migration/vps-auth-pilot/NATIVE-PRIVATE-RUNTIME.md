# Next OS — private persistent candidate (NO-GO public)
This adds a real, private Node entry point separate from all QA launchers.
No seed, schema creation, password reset, role creation, provider call, gate
activation or database write is performed at startup. Auth/operation requests
use existing native services. The listener binds only 127.0.0.1 with real TLS;
untrusted forwarded HTTPS headers are never accepted. /health/live is process
liveness. On direct loopback TLS, /health/private-ready checks fresh read-only
PostgreSQL reachability through the configured base runtime roles, including
role identity, target database and whether it is writable primary. A bounded,
coalesced database observation is retained for five seconds, and the platform
gate is checked independently. /health/private-ready retains scoped diagnostics;
the public /health/ready response exposes only availability and currently stays at
503. Do not attach the public proxy before real release evidence.

## Before installing
- Confirm the real PostgreSQL target and dedicated encrypted volume.
  Provide its private SCRAM Unix socket at /run/nextos/postgres; never publish
  port 5432. Validate existing schema and ACL backup before making changes.
- Create fresh distinct LOGIN NOINHERIT roles named in native-private-runtime.mjs
  using separately generated 32-byte hex passwords and no memberships,
  elevated flags or object ownership. Review and apply
  native-private-role-grants.sql to the reconciled target only. This reproduces
  the already tested column-level grant pattern; application tenant checks
  remain essential, and this is not full RLS or an exact ACL diff.
- Install reviewed Node 24 release and pg@8.16.3, with existing shared TS sources.
  Build login, original-ui and react distributions using their existing Vite
  configs. Set /opt/nextos-production/current to the reviewed, root-owned
  release and verify it is not writable by the runtime account.
- Provision a dedicated unprivileged nextos-private user and the existing
  socket-access group; use the systemd unit after reviewing paths and port.
  Each credential is a separate root-managed file under /etc/nextos/private,
  mode 0600. Systemd supplies private copies. Never store values in Git/chat.
  settings.json contains database, unused loopback port (e.g. 18443), and
  firstAccess (false initially). db-* files contain independent 64-hex
  passwords. key-* files contain independent stable 64-hex keys; retain them
  with encrypted recovery material. google.json contains the separate team
  Google clientId and clientSecret. fullchain.pem/privkey.pem are the reviewed
  domain certificate and key. Do not reuse Drive credentials.
- For an initial configuration-only check use the unit with --check instead
  of --serve. It validates actual role login, basic ACL restrictions, artifacts
  and certificate/key correspondence without listening or exercising OAuth.
  Run the private candidate after review. Validate using trusted TLS with
  hostname nextflowss.com resolved to loopback; do not disable verification.
  No public proxy/DNS action is part of this change.

## Remaining gates
The first-access switch stays off until the four eligible profiles are
provisioned through verified identities and scoped permissions, and protected
invitation issuance is ready. This runtime deliberately does not seed users.
Private PDF storage is disabled by default (`portalPdfs` omitted or false).
An isolated `nextos_migration_*` database may opt in after reconciling bindings.
Mount the encrypted PDF export read-only at `/var/lib/nextos/private-pdfs`.
The directory and entries must be root-owned, with a dedicated service read group:
use 0750 for the directory and 0440 for `manifest.json` and `<objectId>.pdf`.
Ancestors must be root-owned, not symlinks or writable by group/other.
Never place production scripts or unreconciled legacy aliases in this mount.
The manifest is an array of scoped binding descriptors; derive object IDs with
`derivePrivatePdfObjectId`. Before enabling, reconcile raw PDF byte checksums
and canonical contract version/hash, and validate actual portal downloads. A
configuration check does not verify all bytes or proof of account access.
Set `portalPdfs:false` and restart only the private service to roll back.
The switch is rejected for the production database name. Drive consent/workers, Calendar, WhatsApp, Meta, Push and OpenAI
remain separately gated, not enabled by this launcher. Verify login/recovery,
full original module parity, integrations, attachments, least privilege,
external backup and restart recovery before any public release. Validate
Traefik certificate installation and ACME renewal separately.

The direct diagnostic also reads the platform company gate through the
existing operational pool. An available database with an unreconciled,
missing, inactive, or ambiguous platform company is not operationally
ready. Neither result opens a public release, authorizes OAuth enrollment,
or starts any worker.

### Production readiness endpoint (default NO-GO)

On the real TLS listener, GET or HEAD /health/ready exposes only ready or
unavailable and is never cached. The release policy is the frozen list in
native-public-readiness.mjs: every mandatory capability needs a reviewed,
explicit read-only probe. Each success rechecks the live runtime and tenant
without a positive cache. A missing probe, non-boolean result, failure or timeout
returns 503. The private launcher wires only the PostgreSQL role/target/primary
probe and the platform operational probe. It cannot go green until the remaining
capabilities have observed operational probes. Staging, static settings, fixture
success, prior provisioning, and /health/private-ready are not release evidence.
No role, tenant, provider, DNS or proxy state is changed by polling this endpoint.
