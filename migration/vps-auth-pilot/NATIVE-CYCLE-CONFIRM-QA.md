# Cycle confirmation candidate (QA only)

Baseline: public 3cfc2d9 plus the disposable lock capability. Preserve the
normal preview, CRM, PWA, auth, tenant isolation and all provider integrations.
The native handler may take an explicitly supplied, separate transaction and
key. No available launcher enables it. The SQL migration continues to reject
non-QA databases. The browser independently defaults to no save control.

Review and save use the same planner and locked database scope. The review
does not create receipts or write data. Saving requires explicit confirmation,
a revision and a keyed digest of the reviewed graph and meaningful plan. Replay
returns the prior receipt; changes to the graph require a new review. The tenant,
profile, company, contract and cycle restrictions stay in force. Legacy clients
with no archival field are eligible only with explicit active status, no archival
metadata and a canonical linked unarchived contract for the same tenant and client.
No customer record is rewritten by the reconciliation action.

Acceptance: original modal renders and waits for confirmed save, persists on
reload, rejects stale plan and unauthorized actor; no terminal or approval action.
Production NO-GO until the integrated candidate passes restored-copy browser
validation and a bounded deployment/rollback and privilege migration are reviewed.
