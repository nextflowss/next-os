# Native financial settlement — isolated candidate
Baseline: legacy regression recovered at 6798d4b (600/600); native 58/58 at f9185d4.
Scope: existing settle_financial rule via original shared core; no real transactions.
Requires an explicit company readiness gate, active session, original update permission,
dedicated SQL transaction, serialized tenant command, confirmed source and cash movement,
and durable receipt. Pix/cash and partial/total are recorded separately, with exact
date and amount; original source notes, values and links are preserved. The explicit
payment date is required to make retries stable across midnight. A replay does not
change timestamps/revisions; changed intent conflicts. Imported historical movements
without a native receipt cannot silently be adopted. Gate defaults false; duplicate
active keys abort the migration. No automatic grants. The audit receipt records only
internal references and keyed fingerprint, not documents, notes or payment proofs.
Tests cover rollback when audit is unavailable, scope, history, replay and balance,
with separate PG16 HTTPS integration and previous backend regression. No RLS/role
provisioning for production, reversals, batch UI, contract generation, notifications,
provider credentials, restore, DNS or deploy performed. These remain gates for production.
Revert this commit on the development branch if needed; no real database changed.
