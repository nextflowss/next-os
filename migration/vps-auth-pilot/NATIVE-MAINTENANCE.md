# Original daily maintenance connected to persistent native scheduler
Baseline 22783b9: 600 legacy, 77 native, 128 targeted frontend, Chromium finance
and PG16 HTTPS approved. This candidate extracts the existing
maintainOperationalDeadlines handler into a portable core without changing
legacy behavior. The legacy handler retains its SDK and default auth path.
The private native worker callback reuses the same core, no SDK and no HTTP
route or external network calls.

Native effects: original monthly contract period, cycle creation, task/weekly
piece deadlines, individual script evidence (RoteiroGeracao and RoteiroControle),
cycle health/progress, project advancement, original event metadata and a
durable Drive request per new cycle. Each company job holds the scheduler's
transaction and tenant lock. Any incomplete source, caught legacy error,
invalid receipt, conflicting project read model or missing audit/outbox
causes rollback of the entire job. Source records are never deleted.

Explicit additional native safety decisions: evidence_ready defaults false,
no ambiguous cross-parent piece changes, invalid active contract dates or
missing client/product fail closed; active client and responsible membership
are checked before creating a cycle. Archived manual script rows do not
authorize completion; manual task status overrides are not automatically
overwritten. At the original 500-row read cap the job is blocked rather than
assuming completeness. Stale jobs cannot create cycles for a different day.
Project summary status is changed in the same transaction as its canonical
record. Original events are captured as minimal durable metadata, not the
complete historical EventoSistema entity. A queued Drive job is NOT a
created folder.

New schema extends canonical operational storage for script evidence and
adds separate audit/outbox tables. Requires explicit full reconciled source
data before enabling the evidence gate. No automatic gate activation, role
provision, provider credential, dependency change, production worker, or
network calls. Drive delivery/reconciliation, Calendar/WhatsApp/Meta/OpenAI,
push and other module parity remain separate. Test-only PG16 fixture runs as
owner of the disposable database, not a proof of production least privilege.
No production deploy; rollback candidate commit (no real data touched).
