# Nominal project-task release, default closed

The Google-only WWW runtime can use an optional, operator-reviewed server
setting `projectTaskLifecycleAuthorization`: exact `companyId`, `identityId`,
`profileId`, `projectId`, and lower-case SHA-256 `profileDigest` of the original
PostgreSQL operational profile JSONB text. The actual connection must identify
the same installed operational database; the setting does not reconfigure
login, readiness, roles, table permissions, or provider credentials.

The generic Tarefa lifecycle gate cannot open any of these writes. Require its
exact company row to remain explicitly false; a missing or true gate, no
nomination, revoked user/member, inactive company/profile, changed digest, wrong
role/company/project or nonactive project closes the route. Contract and
project gates are unchanged. The existing independently guarded manual task
status and automation paths remain separate.

This slice creates only a pending, unlinked-to-cycle/dependency/deliverable
task of type Outro, with the named operator as sole responsible profile, under
one active reviewed project and its reconciled customer. If the canonical
legacy client lacks the archived property, require a matching same-company
listing row (identity, name, person type and status) explicitly not archived.
Absent or divergent projections and explicit null/true are rejected without
changing the canonical data. It updates only
title, due date, priority, description, checklist or estimate on a task created
under this release, still pending and matching that scope. Imported rows are
not implicitly elected because they resemble new tasks. No edits to files,
finance, responsibility, status, archival, links, or scope. Keep the existing
audit, hash-based receipts, PostgreSQL per-company advisory lock and replay
checks; use a separate internal receipt namespace for this command.

No schema, grants or setting are applied. Do not enable the generic task
gate. To withdraw, remove the nomination and validate the release denies the
write again while ordinary reads still work. Drain in-flight requests or wait
for the company advisory lock before declaring the rollback complete. Preserve
receipts and legitimate business state; no database restore, no delete.

Before a real release: identify the nominated active user/project from actual
VPS evidence, inspect PostgreSQL app-role privileges, restore a fresh backup
in isolation and run the candidate through the real proxy and desktop/mobile
browser before promotion. This change does not claim production activation,
whole-module parity or public readiness.
