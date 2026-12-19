# Retry for pending standalone project tasks in the native staff UI

Scoped follow-up to the QA CRM revision. The original task modal now reuses
one command ID for an unchanged native pending-task create or metadata edit
under the same user, company, profile and open form. If the response is lost,
the user can retry; the existing native transactional receipt deduplicates the
command. Validation immediately before submission refuses to send the command
if the active profile or company changed. An empty automatic `comentario_ia`
default is omitted from native create only; a real comment is not dropped or
accepted by bypassing the native contract.

No backend behavior, schema, grants, gates, legacy callers, Drive, cycle,
approval, status, dependency, responsibility, finance, or archival workflow is
changed. IDs are kept only in memory for the same edit session; reopening or
reloading the form does not preserve them. Other task entry points (including
agenda and cycle workflows) are not part of this slice. An unknown result
followed by a changed form is a different command, not a deduplicated retry.

Evidence: original modal retry with simulated response loss; service-level
scope and request checks; task status/agenda/cache regressions; PostgreSQL 16.16
fixture verified gate-off denial, blocked wrong tenant/role, exact form create,
single create after replay, metadata edit, conflict after changed intent with
the same command ID, and rollback on audit failure. Lint and both frontend
builds passed. No production writes, grants or publication.

Release: NO-GO on enabling the generic task gate. It covers other lifecycle
actions and there is no evidence yet through the production-matched image,
Traefik and real browser with nominal authorization for the bounded actions.
Do not mark tasks, cycles, or integrations fully migrated. Rollback: omit or
revert this source-only patch; there is no migration or data change to undo.
