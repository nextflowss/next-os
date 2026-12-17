# Importação privada de versões contratuais

Base 260c4020. O preflight anterior apenas contava vínculos. Esta etapa adiciona
linhas em nextos_portal_pilot.contract_snapshot sem alterar links, arquivos,
aceites, usuários ou indicadores de prontidão. Não usar para reativação.
Não altera interfaces públicas. Não instalar no serviço web.

1. Separar os documentos individuais com vínculo revisado, dentro da vigência.
   Reter casos duvidosos, expirados ou sem original. Não criar novos links
   para satisfazer a chave estrangeira. Comparar os IDs de origem e destino
   com a decisão de mapeamento fora do processo. Não imputar vínculo a partir
   de um contrato que tenha vários links. O identificador do link legado
   não prova a equivalência com o hash do link de destino.
2. Usar Node 24, pg já instalado, PostgreSQL 16 isolado com schemas operacionais
   e de portal, backup e socket local. Conta nextos_portal_contract_import com
   acesso restrito à base nextos_migration_* e leitura das tabelas consultadas,
   INSERT apenas em contract_snapshot. FOR SHARE também requer privilégio
   UPDATE em ao menos uma coluna das tabelas bloqueadas. Não ampliar permissões
   de papéis da aplicação. Usar somente no ambiente isolado de migração.
3. JSON privado do operador em arquivo 0600 fora do Git, com companyId,
   expectedCount (contagem independente do lote aprovado) e items. Cada item
   contém document (ContratoDocumento original), share (somente id, enabled,
   revoked_at, empresa_id, client_id, cycle_id, project_id) e entry (registro
   kind=contract do manifest.json aprovado do leitor privado, incluindo
   objectId, escopo, versão, documentId, documentHash, sha256 e byteLength).
   Conferir a associação original ao PDF independentemente do manifesto.
   Nunca incluir PIN, token ou senha de usuário. Conexão em outro arquivo
   0600 com database, user e password conforme privateConnection.
4. Em migration/vps-auth-pilot, executar no contexto privado:

       node native-portal-contract-import.mjs --check /private/batch.json /private/operator.json /private/pdfs

   O check executa as inserções com ROLLBACK. Antes do uso real, validar
   em PG16 descartável com vínculos desativados, escopo incorreto, repetição
   e falha no meio do lote. Confirmar comportamento dos gatilhos locais.
   Para persistir somente no banco isolado revisado, substituir --check por
   --apply-isolated. Conferir contagens e reler versões após commit.
   Em caso de resultado incerto, reconciliar antes de tentar novamente.
   Para reverter, usar o backup verificado na cópia isolada. Não apagar
   versões preexistentes, nem restaurar por cima do banco ativo.

Testes locais com banco simulado e leitor de bytes real:
node --test native-portal-contract-import.test.mjs native-legacy-contract-integrity.test.mjs nextos-portal-reconciliation-preflight.test.mjs

Pendente homologação PG16 e arquivos reais. Sem autorização de publicação.
