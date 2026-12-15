# Daily operational scheduler — native candidate

The original Base44 maintainOperationalDeadlines automation runs once daily at
10:05. The native scheduler infrastructure retains that time in
America/Sao_Paulo, with a unique tenant/date job, readiness gate disabled by
default, PostgreSQL row locking, a per-company advisory lock, a transaction
savepoint for all DB work, retry with bounded backoff and a blocked state
after five failures. It does not enqueue historical dates implicitly.
Only aggregate allowlisted counters and fixed error codes enter the receipt.

No default maintenance callback exists: without a configured, reviewed handler
the scheduler cannot enqueue or run a job. The original maintenance routine
still needs a tenant-scoped storage adapter and completeness checks for
RoteiroGeracao/RoteiroControle, linked active contracts and their cycles,
project/read-model consistency, holiday/agency hours and Drive folder work.
The callback must be DB-only; external effects must be persisted atomically
in an outbox and separately delivered with provider-side reconciliation.
No external request in the transaction. Do not fake an outbox/audit receipt.
Provision a distinct least-privilege scheduler role after validating lock
permissions; no production grant, running daemon, cron, gate activation,
provider credential or real data mutation is included.

Synthetic PostgreSQL-compatible PGlite tests verify time, company gates,
idempotent enqueue, rollback on invalid receipt, retry, blocked state.
This is infrastructure, not a successful migration of the daily automation.
Rollback: revert candidate code; real database untouched. NO-GO for release
until original maintenance effects and production integration are verified.
