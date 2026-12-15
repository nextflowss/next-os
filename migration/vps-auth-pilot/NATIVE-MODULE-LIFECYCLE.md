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
