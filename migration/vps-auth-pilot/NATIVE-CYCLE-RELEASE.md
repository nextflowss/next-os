# Initial bounded release: manual cycle reconciliation

No server changes are implied by this source. Default remains the original
read-only preview. Activate one named operator, company and current cycle only
after restoring the current PostgreSQL schema, comparing the release image to
the deployed commit, passing the actual proxy/browser flow and confirming both
the previous image and database rollback.

1. Take and verify the encrypted pre-change backup without exporting customer
   records from the VPS. Inspect current locks and match the old image and TLS
   identity. Test the additive DDL on a no-network restored copy. Its bounded
   lock timeout rolls back the entire DDL on contention; do not retry live in a
   loop. This does not grant the application access to write auth, clients,
   company, gate rows, or existing ACLs. It adds a nominal scope function and
   an append-only reconciliation receipt.
2. Enroll exactly one verified operator/profile/company/cycle in the gate, OFF.
   Verify that the operator is an active administrator in the exact company.
   Staff OAuth remains unchanged; never use an email match as nomination.
3. Configure that exact tuple in the root-only runtime settings
   `cycleReconciliationRelease: {companyId, cycleId, actorId, profileId}`.
   Build with `VITE_NEXTOS_CYCLE_CONFIRMATION_QA=true` for the preview's review
   control. Before opening the gate verify preview/login and denied writes with
   the candidate connected via the existing host. No global rollout.
4. Validate exact active cycle plus active contract dates in São Luís. Never
   enroll archived, expired or historical items. Verify stale review, replay,
   roles, no automatic approval and no finance, calendar or portal side effects.
5. Reversal: transactionally set the exact gate `enabled=false`, retaining the
   receipt and previous data; remove the runtime setting and route back to
   the verified previous release. Test that writes are rejected and preview
   remains available. Do not drop DDL, restore the database or rewrite history
   to roll back the switch. A separately approved data correction is required
   to reverse an already committed business action.

Release DDL differs from the QA-only design by pinning actor and profile as
well as cycle and company. The runtime additionally checks the exact same
tuple, Google-only WWW host and the known operational database. It derives
a domain-separated confirmation key and has no permission to enable the
gate or modify receipts. The browser presents the write control only to
admin, and the server always checks both current date windows before a new
review or write, independent of the frontend. The Chromium/PostgreSQL smoke
exercises a stale review, expiry crossing, idempotency and operator gate
rollback with real PostgreSQL, without production writes.

## Candidato QA: ampliação nominal dentro da mesma empresa

O formato nominal de ciclo único permanece compatível. O formato alternativo
`cycleReconciliationRelease: {companyId, cycleIds: ["id1", "id2"], actorId, profileId}`
aceita dois ou três IDs distintos, exclusivamente para a mesma empresa,
operador e perfil. Não admite curingas, grupos, descoberta automática ou
operações em lote. Nenhum SQL, privilégio, autorização de perfil ou formato
do recibo muda. Cada ciclo ainda precisa de seu próprio registro habilitado
na tabela de gate; a existência da entrada em somente uma das camadas não
habilita gravação. O recurso permanece desligado sem configuração nominal.

Antes de promover: restaurar uma cópia atual, identificar as discrepâncias
por comparação com a origem, revisar o vínculo de cada ciclo ao cliente e
contrato vigente, conferir se não é terminal e validar o plano de recálculo
sem efeitos de aprovação, publicação, financeiro ou agenda. Não habilitar
ciclos indefinidos ou históricos. Homologar um segundo ciclo na cópia primeiro,
comparando efeitos com a versão publicada e confirmando isolamento, recibos
e concorrência. Aplicar a mesma verificação de imagem/backup/rollback do
primeiro gate. O operador escolhe revisar e confirmar cada ciclo; o deploy
não recalcula registros automaticamente. É possível desabilitar somente o
novo gate sem perder o acesso ao primeiro ou apagar seu histórico.
