# Bounded native contract, project and task lifecycle
Candidate only. Original authorized-data core, tenant scope, role permissions,
per-company/resource readiness gates, durable command receipts, project listing
projection and original responsibility events are retained transactionally.
Supports contract draft creation/edit, observations on existing contracts,
soft archive/restore of proposal/closed contracts; project planning creation,
nonterminal edits and soft archive/restore; pending task creation, metadata
edits and soft archive/restore. Existing manual task status path is unchanged.
Financial activation/termination, signed document/AI-proposal integration,
project finalization, task dependency/reassignment/status handoff, cascade
restore, project Drive/portal delivery onboarding are NOT covered. No hard
deletes. A new command ID after a lost response is not automatically deduped.
Original UI may submit unsupported fields; browser mutation QA remains required.
Apply native-module-lifecycle-schema.sql after operational schema. Restricted
runtime requires SELECT on gate/receipts/project projection; INSERT on receipts
and INSERT/UPDATE on project projection in addition to existing operational
record permissions. Never grant gate writes, deletes or ownership. Gates
default off; no production role changes, real data or external calls.

## Project completion follow-up
The original fixed internal-cost expense callback now has a narrow transactional
adapter. Completing a project from a nonterminal state through update requires
the separate project_completion_gate; the original paid internal-cost ledger
record, project state, listing projection and completion receipt are committed
together. This reproduces an internal accounting record, not a transfer or
payment to an external provider. Same-key replays reuse the original receipt.
Existing expenses are reused only when their original context, amount and
classification match exactly. Missing historic expenses, conflicting duplicate
keys, post-completion changes to cost/client/contract/type, and reopening are
blocked for explicit reconciliation; project cancellation remains blocked.
Apply native-project-completion-schema.sql after native-module-lifecycle-schema.sql.
Grant runtime SELECT on project_completion_gate and INSERT on the listed
completion receipt columns; do not grant gate writes or receipt modification.
The unique cost-key index intentionally rejects unresolved historical duplicates.
Keep gates disabled until canonical data and actual workflow are reconciled.
No production migration, real ledger entries or payment was performed.
