# Cycle write browser harness (isolated QA only)
Baseline 3cfc2d9 plus the existing cycle planner and scoped lock candidate.
Plan: exercise recorded progress → explicit confirmation → real PostgreSQL 16
transaction → reopen/reload, using the current HTTP boundary in a disposable
loopback harness. Confirm retry has one receipt and deny a Production profile.
The harness introduces no deployment route, package, Base44 change, schema
migration for production, or write to any real record. Synthetic fixtures only.
An isolated restore on the VPS and the original React modal remain mandatory
before assessing release. Discard the disposable database and harness to undo QA.

Runner (repo root): python3 migration/vps-auth-pilot/qa/cycle-browser/bridge.py PG16_BIN CHROMIUM PLAYWRIGHT_ENTRY
Run again with NEXTOS_QA_MOBILE=1 for the mobile viewport.
Both passed: cancel leaves zero receipts; 21% persisted to 50%;
the original React preview modal displayed 50% after reload; exactly one
receipt after replay; stale revision, a Production account and another tenant
were denied; manual status and the other tenant's value were unchanged.
The save and review controls are the original React modal with its QA
flag enabled; the preview read scope is a synthetic fixture. No claim is
made about production, or the combined candidate against a real restore.

Escopo múltiplo nominal: executar o mesmo comando com
`NEXTOS_QA_RELEASE=1 NEXTOS_QA_CYCLE_LIST=1`. A fixture testa dois ciclos
permitidos com gates separados, um terceiro com gate no banco mas sem
nominação no runtime, rejeição de confirmação de outro ciclo e preservação
de revisão/recibos distintos. Nenhuma configuração ou dado real é utilizado.
