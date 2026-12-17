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
