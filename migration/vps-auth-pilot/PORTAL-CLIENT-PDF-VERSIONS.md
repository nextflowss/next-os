# Staging only: multiple approved client PDFs

The legacy single-PDF lookup is unchanged when the option is off. This
additive projection represents only independently reconciled, approved
Cliente artifacts; it does not copy, infer, approve, expose or reissue any
existing file/link. There is no writer or runtime approval grant.

For an isolated migration database only, apply the optional schema and the
separate read-only role grant while the candidate is stopped. Keep original
single-file rows for rollback. An approved operator must verify the exact
existing native link, company, customer and cycle/project, the source
generation and independently approved version/date, and actual PDF SHA-256.
Never promote a generic Drive alias or a Produção PDF. Hold unresolved or
ambiguous approvals; do not select the latest upload or infer approval from
copy/metadata alone. Assign a unique opaque UUID per version; source version
must match its independently verified PDF manifest descriptor. Revocation
is a separate reviewed operation; the runtime reads only unrevoked rows.

After controlled verification, `portalPdfVersions:true` with
`portalPdfs:true` in protected settings lets the authenticated access response
list opaque IDs and approval dates. It serves only explicitly selected
versions in the same authorized scope; old unqualified downloads do not
fall back while the option is on. Rollback: disable `portalPdfVersions` and
restart the private service; do not delete files or bindings.

Required before recommending rollout: verified staged manifest/storage,
reviewed permissions and HTTPS/browser/PG16 tests covering multiple versions,
wrong company/client/link, revoked versions and technical rollback. This is
not a customer release, no writes to real data, and no public DNS change.

## Integration checkpoint: dedicated Docker candidate

This integration carries the three reviewed revisions from `91e948b` onto
deployment baseline `ab8acf6`, preserving the worker ACL fix and pinned
PostgreSQL mirror. The old runtime `4ded000` remains installed on the VPS.
The integrated PostgreSQL 16 smoke test now exercises the optional schema
and direct LOGIN role, authenticated HTTPS selection of two distinct PDFs,
foreign-scope rejection, duplicate selectors, revocation and logout.
It uses synthetic documents; no real customer approval is inferred.

For the private Docker operator: use a disposable database clone and the
existing encrypted volume, not the active database, for first integration.
Mount only a dedicated verified manifest/object directory read-only at
`/var/lib/nextos/private-pdfs`, with a protected root-owned directory
chain and file permissions compatible with the non-root runtime. Never
mount the entire encrypted volume or the Docker socket. Keep the 5
production PDFs out of the customer reader. Do not replace the running
container or enable either portal flag before the exact source approval
and link reconciliation, ACL review and private QA are complete. Verify
the same container and settings through `--check` before serving. Preserve
the current release, settings and prior bindings for rollback. Public
readiness, the DNS, the shared proxy, real identities and providers stay
unchanged. A successful CI run is not authorization to publish.
