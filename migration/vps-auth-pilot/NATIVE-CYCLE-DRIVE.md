# Native cycle Drive queue consumer
Baseline 9263b9c: 600 legacy, 81 native and 128 targeted frontend tests
approved; original finance and cycle/standalone deliveries Chromium tests
passed. This additive candidate consumes the durable cycle_drive_outbox
created by the original daily maintenance adapter. It does not alter the
legacy Base44 handler or the SPA.

It retains the original v8 cycle structure: client root, assets, year,
month, 01_ROTEIROS, private 02_ROTEIROS_PRODUCAO, 03_SELECIONADOS,
04_ENTREGAVEIS, Imagens and planned Gravação N subfolders. The video/flyer
compatibility IDs refer to the final deliverables root. No legacy raw
folder is created. The worker validates the original active contract
period, canonical client/cycle/product/evidence, unique company root and
linked active staff. It verifies role tags, names, parent and folder IDs
and retains existing references. Ambiguous legacy folders, unmatched
bindings, existing referenced PDFs and broad/incorrect private ACLs
are blocked for review; it never retags, moves, deletes or exposes a
populated unshared folder. It only creates explicitly reviewed reader
by link on the three original public destinations; internal production
remains private. It does not revoke unknown old grants or promote old
readers silently. The operator must reconcile the entire root ACL and
existing file-level ACLs separately before enabling. Staff permissions
use active linked admin/production identities, not global email lists.

A dedicated DB connection holds a session advisory lock across provider
operations. The Google files.generateIds result is persisted BEFORE create;
retry confirms the same ID after lost responses. No remote call in a
database transaction. Remote objects may remain after local commit
failure and are reused, not deleted. Each write rechecks the company gate
and source snapshot; no new request should be started after a detected
gate change. An already in-flight provider operation is not cancellable
by a database gate. Canonical links, revisions, append-only confirmation
receipt and delivered state commit together, after verification. Failures
retry with bounded delay or block; a crashed fifth attempt blocks on the
next worker tick. No secrets are recorded; accessToken is supplied by an
explicit per-tenant credential resolver. A revoked/incorrect credential,
unknown sharing policy or conflicting source requires review.

Google reference: https://developers.google.com/workspace/drive/api/guides/create-file
and https://developers.google.com/workspace/drive/api/reference/rest/v3/files/generateIds .
Tests use a deterministic HTTP emulator and disposable PGlite/PostgreSQL
16; no live Google calls or real permissions. Production role, credentials,
Google ACL and roots, permanent worker setup, imports, project/standalone
Drive upload and legacy file-level sharing still require review. No
Calendar/WhatsApp/Meta/OpenAI/push delivery in this patch. No gate activated,
no deployment or DNS changes. Revert candidate commit if necessary; do not
delete remote folders as rollback. Review durable reservations and
reconcile any remotely completed operation before resuming.
