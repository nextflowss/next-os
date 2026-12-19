# Historical portal migration preflight (no activation)

Use the source graph checker with only reviewed metadata: tenant, client,
contract, scope, version, lifecycle, and historic receipt references. Do not
pass PINs, legacy link tokens, session tokens, or document snapshots to the
metadata checker. Results are counts and issue codes, never grants.

Verify each full source contract snapshot separately with
`verifyNativeContractSnapshotIntegrity` in the protected export environment.
Older individual documents signed the original fields before consolidation
metadata was introduced. The compatibility verifier accepts the historical
hash only when the newer fields are absent or neutral defaults; it never
rewrites the canonical hash or accepts unsigned consolidation fields.
The canonical hash is not a PDF byte hash. Before loading a private portal
object, verify the immutable bytes and their exact source association.

A legacy enabled flag is not authorization to reissue. Reject ambiguous
tenant/client/anchor ownership, compare live entitlement and expiry with the
original portal rules, and keep old revocations authoritative. Historical
acceptance may be preserved even when its originating link was revoked;
it must never revive the link. Issue replacement credentials only via a
reviewed private delivery flow. Do not manufacture a PIN, a linked PDF, an
expiry, or evidence of acceptance to fit the target schema.

Os contadores distinguem a correspondência canônica do documento da origem
inequívoca do aceite. Conserve todos os registros históricos em arquivo seguro,
mas retenha para revisão duplicidade no mesmo documento/versão/hash, falta de
vínculo com o ciclo/projeto e contrato originais, e aceite registrado depois
ou no instante de uma revogação. Mesmo um aceite com origem inequívoca não
autoriza a entrega do PDF sem bytes imutáveis e uma permissão atual independente.
