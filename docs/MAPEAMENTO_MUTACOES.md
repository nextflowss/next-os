# Mapeamento de mutações do Base44 no Next OS

Data do levantamento: 13/07/2026  
Escopo: estado atual do repositório `C:\Projetos\next-os-github`  
Natureza desta entrega: somente análise e documentação; nenhum código-fonte ou schema Base44 foi alterado.

## 1. Objetivo e método

Este documento inventaria todas as operações de escrita direta no Base44 encontradas no frontend e nas funções backend do Next OS antes da criação de uma camada central de serviços e comandos.

Foram pesquisados:

- `entity.create`, `entity.update` e `entity.delete`, inclusive o despacho dinâmico da Central IA;
- `.create`, `.update`, `.delete`, `bulkCreate` e `bulkUpdate` sobre entidades Base44;
- `useMutation`, chamadores de `mutateAsync`, funções backend invocadas pelo frontend e gravações disparadas automaticamente;
- consumidores, schemas, vínculos, efeitos colaterais, atualização de cache e mecanismos atuais de auditoria.

Resultados objetivos da busca:

| Item | Resultado |
|---|---:|
| Pontos de chamada direta de escrita Base44 | **70** |
| `create` | **28** |
| `update` | **28** |
| `delete` | **14** |
| `bulkCreate` | **0** |
| `bulkUpdate` | **0** |
| Entidades com escrita estática direta | **11** |
| Despachante dinâmico adicional | **1**, com 8 entidades permitidas |

As 70 ocorrências não incluem `Map.delete`, `URLSearchParams.delete`, estado React, `localStorage`, criação de `Blob` ou chamadas de IA sem persistência. A criação de pastas no Google Drive não é uma mutação Base44, mas foi registrada como efeito externo do fluxo que atualiza `Cliente`.

## 2. Legenda e critérios

### 2.1 Invalidação e recarga

- `RQ(...)`: `queryClient.invalidateQueries` nas chaves indicadas.
- `RQ(all)`: invalidação ampla de todas as queries TanStack Query.
- `REFETCH(...)`: `refetch()` explícito das queries da página, sem invalidá-las.
- `LOAD(...)`: nova leitura manual por função local `load`, fora do cache TanStack Query.
- `Nenhuma interna`: a função que grava não atualiza cache; algum chamador pode fazê-lo depois.
- `Nenhuma`: não foi encontrada invalidação nem recarga coerente com a gravação.

### 2.2 Risco

- **Baixo**: escrita isolada, reversível pela interface e sem efeito financeiro ou referencial relevante.
- **Médio**: altera dado operacional, PII, conteúdo público ou metadado com consumidor relevante; pode produzir cache obsoleto ou incompatibilidade de schema.
- **Alto**: exclusão física, dado financeiro/contratual, uso de service role, execução por IA, operação composta não atômica ou risco de órfãos/perda de dados.

### 2.3 Auditoria recomendada

`Sim` significa que a futura camada central deve produzir um evento de auditoria canônico, com ator, origem, comando, entidade, ID, antes/depois e resultado. Para sincronizações automáticas, o evento deve usar origem `automacao` e evitar ruído quando não houver mudança efetiva. Registros de conversa/mensagem comuns não precisam gerar outro evento para cada mensagem.

## 3. Inventário completo das 70 ocorrências

### 3.1 Backend, site público e orquestração central

| # | Entidade | Arquivo, linha e função | Operação | Módulo | Dados enviados | Efeitos colaterais | Invalidação/recarga | Risco | Exclusão física | Auditoria? |
|---:|---|---|---|---|---|---|---|---|---|---|
| 1 | `Cliente` | `base44/functions/createClientDriveFolder/entry.ts:117` · handler `Deno.serve` | Atualizar | CRM / Google Drive | `driveFolderId`, `driveFolderUrl`, `driveFolderCreatedAt` e IDs das 7 subpastas | Antes da gravação, usa service role, cria 1 pasta raiz e 7 subpastas no Drive e tenta compartilhar a raiz com a equipe. Se o update falhar, as pastas externas ficam criadas sem vínculo no cliente | Nenhuma; `ClienteModal` fecha/reabre o modal, mas não invalida `next-os/clientes` | **Alto** | Não | **Sim** |
| 2 | `Cliente` | `src/pages/Quiz.jsx:120` · `Quiz.handleSubmit` | Criar | Site público / CRM | `nome`, `email`, `telefone_whatsapp`, `instagram`, `site`, `investe_em_marketing`, `faturamento_mensal`, `status=lead`, origem do quiz e flag de duplicidade | Cria lead com PII a partir de rota pública; não há deduplicação nem tratamento local de erro | Nenhuma | **Alto** | Não | **Sim** |
| 3 | `Cliente` | `src/lib/nextos.js:126` · `syncClientStatusById` | Atualizar | CRM / sincronização | `{ status: inferredStatus }`, derivado dos contratos encontrados | Pode mudar automaticamente o status do cliente após contrato/ciclo; consulta limitada a 500 clientes e 500 contratos | Nenhuma interna; hooks de contrato/ciclo invalidam clientes quando são os chamadores | **Médio** | Não | **Sim** |
| 4 | `CicloMensal` | `src/lib/nextos.js:144` · `syncCycleMetrics` | Atualizar | Produção / ciclos | `total_tarefas`, `tarefas_concluidas`, `percentual_do_ciclo`, `status_do_ciclo`, `saude_do_ciclo` | Em seguida pode chamar `syncClientStatusById`; os cálculos usam no máximo 500 tarefas e podem sobrescrever status/saúde informados manualmente | Nenhuma interna | **Médio** | Não | **Sim** |
| 5 | `Financeiro` | `src/lib/nextos.js:264` · `syncFinancialRecord` | Atualizar | Financeiro | `dias_para_vencer`, `status_pagamento`, `saude_financeira`, `total_previsto` | Recalcula campos oficiais com base na data atual e nos valores; consulta limitada a 500 registros | Nenhuma interna; páginas chamadoras executam `LOAD(financeiro)` | **Alto** | Não | **Sim** |
| 6 | `Financeiro` | `src/lib/nextos.js:285` · `createFinancialScheduleForContract` | Atualizar | Contratos / financeiro | Parcela calculada: vínculos, plano, renovação, verba, status, nome do registro, valores e vencimento | Faz upsert por posição no array, depois chama `syncFinancialRecord`, causando um segundo update; sem transação | Nenhuma interna; no cadastro de contrato, a invalidação do hook ocorre **antes** de esta agenda ser criada/atualizada | **Alto** | Não | **Sim** |
| 7 | `Financeiro` | `src/lib/nextos.js:287` · `createFinancialScheduleForContract` | Criar | Contratos / financeiro | Mesma parcela calculada da ocorrência 6 | Cria cronograma financeiro automático e depois atualiza os campos derivados; falha intermediária deixa cronograma parcial | Mesma lacuna da ocorrência 6 | **Alto** | Não | **Sim** |
| 8 | `Financeiro` | `src/lib/nextos.js:295` · `createFinancialScheduleForContract` | Excluir | Contratos / financeiro | ID de cada parcela excedente | `Promise.allSettled` aceita falhas individuais; remove parcelas por diferença de quantidade, sem snapshot/compensação | Nenhuma interna | **Alto** | **Sim** | **Sim** |
| 9 | `Financeiro` | `src/lib/nextos.js:314` · `upsertFinancialForCycle` | Atualizar | Ciclos / financeiro | Parcela do ciclo com vínculos, plano, renovação, verba, status, valores e vencimento | Match por posição, seguido de `syncFinancialRecord`; faz parte do fluxo composto ciclo → financeiro | Nenhuma interna; `useOpenContractCycleMutation` invalida financeiro ao fim | **Alto** | Não | **Sim** |
| 10 | `Financeiro` | `src/lib/nextos.js:316` · `upsertFinancialForCycle` | Criar | Ciclos / financeiro | Mesma parcela calculada da ocorrência 9 | Pode deixar parcelas parciais se uma criação/sincronização posterior falhar | Nenhuma interna; invalidação somente no hook externo | **Alto** | Não | **Sim** |
| 11 | `Financeiro` | `src/lib/nextos.js:325` · `upsertFinancialForCycle` | Excluir | Ciclos / financeiro | ID de cada parcela excedente do ciclo | Exclusões paralelas com falha absorvida por `allSettled`; sem transação | Nenhuma interna | **Alto** | **Sim** | **Sim** |
| 12 | `Tarefa` | `src/lib/nextos.js:341` · `createTasksForCycle` | Excluir | Produção / ciclos | IDs das tarefas existentes quando `overwrite=true` | Remove fisicamente todas as tarefas do ciclo antes de recriá-las; falhas são absorvidas e a recriação continua | Nenhuma interna; hook de abertura de ciclo invalida tarefas ao fim | **Alto** | **Sim** | **Sim** |
| 13 | `Tarefa` | `src/lib/nextos.js:348` · `createTasksForCycle` | Criar | Produção / ciclos | `titulo`, `ciclo_mensal_id`, `cliente_id`, `concluida`, `ordem`, `prazo`, `prioridade`, `produto`, `responsavel`, `status`, `tipo`, `checklist` | Cria sequencialmente 8 tarefas padrão e depois recalcula ciclo/cliente; falha deixa lote parcial | Nenhuma interna; hook de abertura de ciclo invalida tarefas/ciclos/clientes ao fim | **Alto** | Não | **Sim** |
| 14 | `PecaConteudo` | `src/lib/nextos.js:375` · `createPiecesForCycle` | Excluir | Produção / ciclos | IDs das peças existentes quando `overwrite=true` | Remove fisicamente peças antes da recriação; pode deixar conversas IA vinculadas e outros consumidores órfãos; falhas são absorvidas | Nenhuma interna; hook de abertura de ciclo invalida peças ao fim | **Alto** | **Sim** | **Sim** |
| 15 | `PecaConteudo` | `src/lib/nextos.js:410` · `createPiecesForCycle` | Criar | Produção / ciclos | Propriedades base do ciclo + nome, ordem e tipo da peça principal de vídeos | Criação automática sequencial; faz parte de fluxo não atômico | Nenhuma interna; hook externo invalida peças ao fim | **Alto** | Não | **Sim** |
| 16 | `PecaConteudo` | `src/lib/nextos.js:421` · `createPiecesForCycle` | Criar | Produção / ciclos | Propriedades base + `nome_peca="Criar story sazonal"`, ordem e `tipo_de_peca=stories` | Mesmo lote automático da ocorrência 15 | Nenhuma interna; hook externo invalida peças ao fim | **Alto** | Não | **Sim** |
| 17 | `PecaConteudo` | `src/lib/nextos.js:432` · `createPiecesForCycle` | Criar | Produção / ciclos | Propriedades base + `nome_peca="Elaborar consultoria"`, ordem e `tipo_de_peca=outro` | Criada somente para produto com tráfego; mesmo risco de parcialidade | Nenhuma interna; hook externo invalida peças ao fim | **Alto** | Não | **Sim** |
| 18 | `PecaConteudo` | `src/lib/nextos.js:443` · `createPiecesForCycle` | Criar | Produção / ciclos | Propriedades base + fallback `Criar conteúdo do mês`, ordem 1 e tipo `outro` | Garante pelo menos uma peça, mesmo sem entrega reconhecida no produto | Nenhuma interna; hook externo invalida peças ao fim | **Alto** | Não | **Sim** |
| 19 | `CicloMensal` | `src/lib/nextos.js:483` · `createCycleFlowFromContract` | Atualizar | Contratos / ciclos | `nome_ciclo`, IDs de cliente/contrato/produto, mês, prazo, pasta e observações | Depois gera/preserva tarefas e peças, faz upsert financeiro, recalcula ciclo e sincroniza cliente; nenhuma etapa é transacional | Nenhuma interna; `useOpenContractCycleMutation` invalida contratos, ciclos, tarefas, financeiro, peças e clientes | **Alto** | Não | **Sim** |
| 20 | `CicloMensal` | `src/lib/nextos.js:485` · `createCycleFlowFromContract` | Criar | Contratos / ciclos | Dados da ocorrência 19 + status/saúde iniciais e métricas zeradas | Inicia fluxo composto com muitas escritas sequenciais; falha posterior mantém o ciclo e os passos já concluídos | Mesma invalidação da ocorrência 19 quando chamado pelo hook | **Alto** | Não | **Sim** |
| 21 | `Catalogo` | `src/lib/nextos.js:514` · `seedCatalogDefaults` | Excluir | Catálogo / sincronização | ID de item cujo slug está em `REMOVED_CATALOG_SLUGS` | Remove produto legado mesmo que strings de referência em contratos continuem apontando para ele; tenta fallback somente se o SDK lançar erro | Nenhuma interna; `useSeedCatalogoMutation` invalida catálogo | **Alto** | **Sim** | **Sim** |
| 22 | `Catalogo` | `src/lib/nextos.js:518` · `seedCatalogDefaults` | Atualizar | Catálogo / sincronização | `{ status: "inativo", visivel_no_site: false }` | Fallback à exclusão física falha; preserva o registro oculto/inativo | Nenhuma interna; hook externo invalida catálogo | **Médio** | Não | **Sim** |
| 23 | `Catalogo` | `src/lib/nextos.js:536` · `seedCatalogDefaults` | Atualizar | Catálogo / sincronização | Objeto completo de cada item de `DEFAULT_CATALOG_ITEMS`, localizado por slug, slug legado ou nome | Sobrescreve preço, escopo, quantidades e visibilidade de itens existentes; lote sequencial, sem rollback | Nenhuma interna; hook externo invalida catálogo | **Médio** | Não | **Sim** |
| 24 | `Catalogo` | `src/lib/nextos.js:538` · `seedCatalogDefaults` | Criar | Catálogo / sincronização | Objeto completo de cada item padrão não encontrado | Cria produtos automaticamente; falha pode deixar catálogo parcialmente sincronizado | Nenhuma interna; hook externo invalida catálogo | **Médio** | Não | **Sim** |

### 3.2 Telas com SDK direto

| # | Entidade | Arquivo, linha e função | Operação | Módulo | Dados enviados | Efeitos colaterais | Invalidação/recarga | Risco | Exclusão física | Auditoria? |
|---:|---|---|---|---|---|---|---|---|---|---|
| 25 | `CicloMensal` | `src/pages/os/OSCiclos.jsx:341` · `CicloModal.handleSave` | Atualizar | Produção / ciclos | Nome, vínculos, mês, prazo, status, saúde, observações, pasta, descrição e orçamento | Chama `syncCycleMetrics` logo depois, que pode sobrescrever status/saúde e também alterar `Cliente` | `LOAD(ciclos, clientes, contratos, catálogo, financeiro)`; não atualiza caches TanStack | **Médio** | Não | **Sim** |
| 26 | `CicloMensal` | `src/pages/os/OSCiclos.jsx:375` · `CicloModal.handleDelete` | Excluir | Produção / ciclos | ID do ciclo | Não verifica nem remove tarefas, peças, financeiro ou conversas vinculadas; cria órfãos por IDs string | Mesmo `LOAD(...)` da página; não recarrega tarefas/peças | **Alto** | **Sim** | **Sim** |
| 27 | `Trabalho` | `src/pages/os/OSTrabalhos.jsx:89` · `TrabalhoModal.handleSave` | Atualizar | Portfólio | Formulário completo: cliente, nome, slug, categoria, textos do case, capa, galeria, visibilidade, destaque e ordem numérica | Pode alterar conteúdo publicado no site | `LOAD(trabalhos, clientes)` | **Médio** | Não | **Sim** |
| 28 | `Trabalho` | `src/pages/os/OSTrabalhos.jsx:90` · `TrabalhoModal.handleSave` | Criar | Portfólio | Mesmo payload da ocorrência 27 | Pode publicar imediatamente porque o padrão do modal é `visivel_no_site=true`; schema não declara RLS | `LOAD(trabalhos, clientes)` | **Médio** | Não | **Sim** |
| 29 | `Trabalho` | `src/pages/os/OSTrabalhos.jsx:98` · `TrabalhoModal.handleDelete` | Excluir | Portfólio | ID do trabalho | Remove case físico e pode retirar conteúdo do site sem trilha de auditoria | `LOAD(trabalhos, clientes)` | **Alto** | **Sim** | **Sim** |
| 30 | `Financeiro` | `src/pages/os/OSFinanceiro.jsx:116` · `handleMarkPaid` | Atualizar | Financeiro | `status_pagamento=pago`, `saude_financeira=em_dia`, data do pagamento e `dias_para_vencer=0` | Confirmação via `window.confirm`; altera recebimento oficial sem comprovante ou auditoria | `LOAD(financeiro, clientes, contratos, ciclos)` | **Alto** | Não | **Sim** |
| 31 | `Financeiro` | `src/pages/os/OSFinanceiro.jsx:249` · `FinanceiroModal.handleSave` | Atualizar | Financeiro | Formulário completo + valores numéricos e `total_previsto` recalculado | Em seguida chama `syncFinancialRecord`, gerando segundo update nos campos derivados | `LOAD(financeiro, clientes, contratos, ciclos)` | **Alto** | Não | **Sim** |
| 32 | `Financeiro` | `src/pages/os/OSFinanceiro.jsx:250` · `FinanceiroModal.handleSave` | Criar | Financeiro | Mesmo payload da ocorrência 31 | Cria registro e imediatamente o sincroniza; exige admin pelo schema | Mesmo `LOAD(...)` | **Alto** | Não | **Sim** |
| 33 | `Financeiro` | `src/pages/os/OSFinanceiro.jsx:259` · `FinanceiroModal.handleDelete` | Excluir | Financeiro | ID do registro | Exclusão física de histórico/cobrança; não verifica vínculos ou comprovantes | Mesmo `LOAD(...)` | **Alto** | **Sim** | **Sim** |
| 34 | `Tarefa` | `src/pages/os/OSTarefas.jsx:77` · `toggleConcluida` | Atualizar | Produção / tarefas | `concluida` invertido e status `concluida`/`pendente` | Recalcula ciclo e pode sincronizar cliente; não grava `data_conclusao` | `LOAD(tarefas, clientes, ciclos)` após sincronização | **Médio** | Não | **Sim** |
| 35 | `Tarefa` | `src/pages/os/OSTarefas.jsx:258` · `TarefaModal.handleSave` | Atualizar | Produção / tarefas | Formulário completo, ordem/conclusão normalizadas, `dependencias`, `descricao` e `orcamento` | Recalcula ciclo/cliente. Os três campos citados não existem no schema atual de `Tarefa` | `LOAD(tarefas, clientes, ciclos)` | **Médio** | Não | **Sim** |
| 36 | `Tarefa` | `src/pages/os/OSTarefas.jsx:259` · `TarefaModal.handleSave` | Criar | Produção / tarefas | Mesmo payload da ocorrência 35, completando `cliente_id` pelo ciclo | Pode falhar/descartar campos fora do schema; depois recalcula ciclo | Mesmo `LOAD(...)` | **Médio** | Não | **Sim** |
| 37 | `Tarefa` | `src/pages/os/OSTarefas.jsx:269` · `TarefaModal.handleDelete` | Excluir | Produção / tarefas | ID da tarefa | Remove fisicamente e depois recalcula ciclo/cliente; dependências em outras tarefas não são verificadas | Mesmo `LOAD(...)` | **Alto** | **Sim** | **Sim** |

### 3.3 Central IA e persistência de histórico

| # | Entidade | Arquivo, linha e função | Operação | Módulo | Dados enviados | Efeitos colaterais | Invalidação/recarga | Risco | Exclusão física | Auditoria? |
|---:|---|---|---|---|---|---|---|---|---|---|
| 38 | Dinâmica: `Cliente`, `Contrato`, `Financeiro`, `Tarefa`, `CicloMensal`, `PecaConteudo`, `Catalogo` ou `Trabalho` | `src/features/os/centralIA/centralIAActions.js:25` · `executeAction` | Criar | Central IA | `action.data` bruto emitido pela LLM | Ignora serviços/regras de domínio e não valida campos por entidade; a proteção é apenas prompt/UX. Pode criar qualquer uma das 8 entidades | `OSCentralIA.sendMessage`: `RQ(central-ia-context)` + `RQ(all)`; confirmação: `RQ(all)` | **Alto** | Não | **Sim, obrigatório** |
| 39 | Mesmas 8 entidades dinâmicas | `src/features/os/centralIA/centralIAActions.js:30` · `executeAction` | Atualizar | Central IA | `action.id` + `action.data` bruto | Pode alterar valores, status e vínculos sem aplicar `ia-security.js`; nenhuma leitura de estado anterior | Mesmas invalidações da ocorrência 38 | **Alto** | Não | **Sim, obrigatório** |
| 40 | Mesmas 8 entidades dinâmicas | `src/features/os/centralIA/centralIAActions.js:35` · `executeAction` | Excluir | Central IA | `action.id` | Exclusão física. O executor não aplica a regra que declara exclusão bloqueada; confia em a LLM usar bloco de confirmação | Mesmas invalidações da ocorrência 38 | **Alto** | **Sim** | **Sim, obrigatório** |
| 41 | `ConversaIA` | `src/features/os/centralIA/centralIAActions.js:51` · `logActionToHistory` | Criar | Central IA / log atual | Título fixo `Log Central IA`, tipo `suporte`, status `ativa` | Cria conversa de log quando não encontra uma. O `catch` externo é silencioso; não usa `RegistroIA` | Nenhuma | **Médio** | Não | Não; esta escrita é o log precário a ser substituído pelo mecanismo canônico |
| 42 | `MensagemIA` | `src/features/os/centralIA/centralIAActions.js:59` · `logActionToHistory` | Criar | Central IA / log atual | JSON com timestamp, usuário, operação, entidade, ID, sucesso/falha, result ID e erro | Só é chamado após execução bem-sucedida no fluxo atual; falha do log não bloqueia nem é reportada; não guarda payload nem antes/depois | Nenhuma | **Médio** | Não | Não; deve ser substituído por auditoria canônica |
| 43 | `Tarefa` | `src/features/os/pecas/GerarTarefasPecaDialog.jsx:65` · `handleConfirm` | Criar | Peças / tarefas automáticas | Título/tipo do template, vínculos, produto=nome da peça, responsável, prazo, status, prioridade, conclusão e ordem | Cria 4–9 tarefas sequencialmente, deduplicadas por título. Template de card/story usa `tipo=producao`, ausente no enum de `Tarefa` | `OSPecas` chama `REFETCH(pecas, ciclos, clientes)`, mas **não** refaz a query de tarefas | **Médio** | Não | **Sim** |
| 44 | `PecaConteudo` | `src/features/os/ciclos/GerarPecasDialog.jsx:74` · `handleConfirm` | Criar | Ciclos / peças automáticas | Nome/tipo, status, ciclo, cliente, `contrato_id`, prazo, produto, responsável, publicação e ordem | Lote sequencial deduplicado por nome. `contrato_id` não existe no schema de `PecaConteudo` | `OSCiclos` executa `LOAD(ciclos, clientes, contratos, catálogo, financeiro)`, sem ler/invalidar peças | **Médio** | Não | **Sim** |
| 45 | `Financeiro` | `src/features/os/contratos/GerarCobrancasDialog.jsx:125` · `handleConfirm` | Criar | Contratos / cobranças automáticas | Cobrança calculada: contrato, cliente, plano, status/saúde, renovação, verba, nome, valores, vencimento e observação | Lote sequencial deduplicado pelo texto de `registro_financeiro`; não chama `syncFinancialRecord` e não vincula a ciclo | `OSContratos` chama `REFETCH(contratos, clientes, catálogo, ciclos, financeiro)` | **Alto** | Não | **Sim** |
| 46 | `PecaConteudo` | `src/features/os/roteiros/RoteiroIAChat.jsx:322` · `handleSend` | Atualizar | Roteiros IA | `roteiros_ia` como JSON e `status_roteiro=gerado` | Também persiste no `localStorage`; os dois campos não existem no schema. Erro do Base44 é capturado e o fluxo continua como sucesso visual | Nenhuma | **Médio** | Não | **Sim, origem IA** |
| 47 | `PecaConteudo` | `src/features/os/roteiros/RoteiroIAChat.jsx:407` · `handleRegenerateIdea` | Atualizar | Roteiros IA | Mesmo payload da ocorrência 46, com roteiro regenerado | Mesma divergência de schema e tratamento não bloqueante; pode haver diferença entre localStorage e Base44 | Nenhuma | **Médio** | Não | **Sim, origem IA** |
| 48 | `ConversaIA` | `src/features/os/roteiros/conversaIAService.js:27` · `getOrCreateConversa` | Criar | IA / conversas | Título datado, tipo, status ativo, peça opcional e data da última interação | Cria automaticamente se a busca não encontrar conversa ativa; concorrência pode criar duplicadas | Nenhuma; telas atualizam apenas estado/sidebar local | **Baixo** | Não | Não |
| 49 | `MensagemIA` | `src/features/os/roteiros/conversaIAService.js:41` · `saveMessage` | Criar | IA / conversas | `conversa_id`, `role`, `conteudo`, `tipo_conteudo=texto`, `ordem` | Chamadores normalmente usam `.catch(() => {})`; histórico pode perder mensagens sem sinalizar falha | Nenhuma | **Médio** | Não | Não |
| 50 | `ConversaIA` | `src/features/os/roteiros/conversaIAService.js:60` · `updateConversa` | Atualizar | IA / conversas | Última mensagem truncada, timestamp e extras como título/flags de roteiro/relatório | Em geral fire-and-forget com erro ignorado; sidebar pode ficar desatualizada | Nenhuma; refresh local é acionado sem aguardar a escrita | **Baixo** | Não | Não |
| 51 | `ConversaIA` | `src/features/os/roteiros/conversaIAService.js:68` · `deleteConversa` | Atualizar | IA / conversas | `{ status: "excluida" }` | Exclusão lógica; mensagens permanecem. Sidebar remove localmente e absorve erro | `LOAD(conversas)` somente em refresh/remontagem; remoção imediata é estado local | **Médio** | Não | **Sim** |
| 52 | `ConversaIA` | `src/features/os/roteiros/conversaIAService.js:72` · `renameConversa` | Atualizar | IA / conversas | `{ titulo }` | Função exportada sem consumidor encontrado no snapshot atual | Nenhuma | **Baixo** | Não | Não |
| 53 | `ConversaIA` | `src/features/os/roteiros/conversaIAService.js:79` · `archiveAndNew` | Atualizar | Roteiros IA / conversas | `{ status: "arquivada" }` na conversa atual | Erro é ignorado e uma nova conversa é criada mesmo assim; pode deixar duas ativas | Nenhuma | **Médio** | Não | **Sim** |
| 54 | `ConversaIA` | `src/features/os/roteiros/conversaIAService.js:81` · `archiveAndNew` | Criar | Roteiros IA / conversas | Título datado, tipo, status ativo, peça opcional e timestamp | Cria nova conversa mesmo se o arquivamento anterior falhar | Estado/sidebar local; nenhuma query invalidada | **Baixo** | Não | Não |
| 55 | `ConversaIA` | `src/features/os/roteiros/conversaIAService.js:94` · `createNewConversa` | Criar | Roteiros, Propostas e Central IA | Título datado, tipo, status ativo e timestamp | Chamado pelos botões “novo chat” das três áreas | Estado/sidebar local; nenhuma query invalidada | **Baixo** | Não | Não |

### 3.4 Mutations TanStack Query e auditoria existente

| # | Entidade | Arquivo, linha e função | Operação | Módulo | Dados enviados | Efeitos colaterais | Invalidação/recarga | Risco | Exclusão física | Auditoria? |
|---:|---|---|---|---|---|---|---|---|---|---|
| 56 | `Contrato` | `src/hooks/next-os/useNextOS.js:64` · `useSaveContratoMutation` | Atualizar | Contratos | Dados validados pelo formulário: código/nome, cliente/produto, status, datas, valores, renovação, duração, SLA, pasta, observações e texto | Depois chama `syncClientStatusById`. Alterar cliente do contrato sincroniza somente o cliente **novo**, não o anterior | `RQ(contratos, ciclos, tarefas, financeiro, clientes)` | **Alto** | Não | **Sim** |
| 57 | `Contrato` | `src/hooks/next-os/useNextOS.js:70` · `useSaveContratoMutation` | Criar | Contratos | Mesmo payload + `codigo_contrato` informado ou calculado | Sincroniza cliente. `ContratoModal` cria o cronograma financeiro **depois** de a mutation concluir e de suas invalidações ocorrerem | Mesma invalidação da ocorrência 56; falta invalidação posterior ao cronograma financeiro | **Alto** | Não | **Sim** |
| 58 | `Contrato` | `src/hooks/next-os/useNextOS.js:95` · `useDeleteContratoMutation` | Excluir | Contratos | ID do contrato | Sincroniza status do cliente, mas não bloqueia/remove ciclos, tarefas, peças ou financeiro dependentes | `RQ(contratos, ciclos, tarefas, financeiro, clientes)` | **Alto** | **Sim** | **Sim** |
| 59 | `PecaConteudo` | `src/hooks/next-os/useNextOS.js:147` · `useSavePecaMutation` | Atualizar | Peças | Formulário editorial: nome/tema, vínculos, canal/tipo/status, prazo/ordem, responsável/produto, arquivo/legenda/publicado e também descrição/orçamento/tarefa | `descricao`, `orcamento` e `tarefa_id` não existem no schema atual; não recalcula ciclo | `RQ(pecas, ciclos, clientes)` | **Médio** | Não | **Sim** |
| 60 | `PecaConteudo` | `src/hooks/next-os/useNextOS.js:148` · `useSavePecaMutation` | Criar | Peças | Mesmo payload da ocorrência 59 | Pode enviar campos fora do schema; vincula cliente pelo ciclo no modal | Mesma invalidação da ocorrência 59 | **Médio** | Não | **Sim** |
| 61 | `PecaConteudo` | `src/hooks/next-os/useNextOS.js:160` · `useDeletePecaMutation` | Excluir | Peças | ID da peça | Não limpa tarefas, conversas ou mensagens relacionadas | `RQ(pecas, ciclos, clientes)` | **Alto** | **Sim** | **Sim** |
| 62 | `PecaConteudo` | `src/hooks/next-os/useNextOS.js:174` · `useTogglePublishedPecaMutation` | Atualizar | Peças | `publicado` invertido e status `publicado`/`aprovado` | Mantém boolean/status acoplados, mas não preenche data real de publicação | `RQ(pecas)` | **Baixo** | Não | **Sim** |
| 63 | `Catalogo` | `src/hooks/next-os/useNextOS.js:194` · `useSaveCatalogoMutation` | Atualizar | Catálogo | Formulário completo: identidade, preços, escopo, quantidades, regras, prazos, flags de entrega/site e status | Pode mudar preço/regras usados por contratos e geradores futuros; não revisa contratos já existentes | `RQ(catalogo)` | **Médio** | Não | **Sim** |
| 64 | `Catalogo` | `src/hooks/next-os/useNextOS.js:195` · `useSaveCatalogoMutation` | Criar | Catálogo | Mesmo payload da ocorrência 63 | Produto pode ficar público conforme flags; schema exige admin | `RQ(catalogo)` | **Médio** | Não | **Sim** |
| 65 | `Catalogo` | `src/hooks/next-os/useNextOS.js:218` · `useDeleteCatalogoMutation` | Excluir | Catálogo | ID do produto | Pode deixar `Contrato.produto_catalogo_id` e `CicloMensal.produto_id` órfãos | `RQ(catalogo)`; contratos/ciclos não são invalidados | **Alto** | **Sim** | **Sim** |
| 66 | `Catalogo` | `src/hooks/next-os/useNextOS.js:229` · `useToggleCatalogoVisibilityMutation` | Atualizar | Catálogo / site | `{ visivel_no_site: !valorAtual }` | Altera exposição no site público; a página pública não compartilha esta query/cache | `RQ(catalogo)` | **Baixo** | Não | **Sim** |
| 67 | `Cliente` | `src/hooks/next-os/useNextOS.js:245` · `useSaveClienteMutation` | Atualizar | CRM | Formulário completo com tipo, identificação fiscal, endereço, contato, responsável, origem, faturamento, marketing, status e observações | Altera PII e dados comerciais; RLS depende do responsável do registro ou admin | `RQ(clientes)` | **Médio** | Não | **Sim** |
| 68 | `Cliente` | `src/hooks/next-os/useNextOS.js:246` · `useSaveClienteMutation` | Criar | CRM | Mesmo payload da ocorrência 67 | Criação permitida sem condição no schema; não cria pasta Drive automaticamente | `RQ(clientes)` | **Médio** | Não | **Sim** |
| 69 | `Cliente` | `src/hooks/next-os/useNextOS.js:258` · `useDeleteClienteMutation` | Excluir | CRM | ID do cliente | Não verifica/remove contratos, ciclos, tarefas, peças, financeiro ou trabalhos; risco amplo de órfãos e perda de PII operacional | `RQ(clientes, contratos, ciclos)`; tarefas, peças, financeiro e trabalhos não são invalidados | **Alto** | **Sim** | **Sim** |
| 70 | `RegistroIA` | `src/lib/registroIA.js:53` · `registrarAcaoIA` | Criar | Auditoria de IA/automações | Tipo/origem/descrição, entidade/ID/nome, status/aprovação/ator, observação/erro e antes/depois serializados | Erro é capturado, apenas impresso no console e convertido em `null`. Nenhum consumidor de `registrarAcaoIA` foi encontrado | Nenhuma; `/os/registro-ia` só atualiza em nova leitura da página | **Médio** | Não | Não; esta própria escrita é o registro de auditoria |

## 4. Cobertura por entidade

As contagens abaixo consideram os 67 pontos estáticos. As três operações dinâmicas da Central IA são mostradas separadamente porque cada uma pode atingir qualquer uma das oito entidades permitidas.

| Entidade | Pontos estáticos de escrita | Observação principal |
|---|---:|---|
| `Catalogo` | 8 | CRUD, visibilidade e seed com exclusão física/fallback lógico |
| `CicloMensal` | 5 | CRUD parcial, criação/upsert automático e sincronização de métricas |
| `Cliente` | 6 | CRUD, quiz público, status automático e atualização por service role |
| `Contrato` | 3 | CRUD pelo hook compartilhado |
| `ConversaIA` | 8 | Criação, metadados, arquivamento e exclusão lógica |
| `Financeiro` | 12 | CRUD, sincronização, schedules e upserts automáticos |
| `MensagemIA` | 2 | Mensagens de chat e log da Central IA |
| `PecaConteudo` | 12 | CRUD, geração automática, roteiros IA e overwrite físico |
| `RegistroIA` | 1 | Helper de auditoria existente, atualmente sem consumidores |
| `Tarefa` | 7 | CRUD, geração automática e overwrite físico |
| `Trabalho` | 3 | CRUD direto na página |
| Despacho dinâmico Central IA | 3 | `create`, `update` e `delete` para 8 entidades |

## 5. Funções e fluxos que geram registros automaticamente

| Fluxo / função | Gatilho atual | Registros gerados ou alterados | Proteção contra duplicidade | Risco de falha parcial | Atualização de cache |
|---|---|---|---|---|---|
| `createClientDriveFolder` | Botão no `ClienteModal`; também aceita `event.entity_id` | Cria 8 pastas externas no Drive, permissões e atualiza 10 campos em `Cliente` | Só verifica `Cliente.driveFolderId` antes de começar; o marcador é gravado no final | **Alto**: falha antes do update deixa pasta externa sem idempotência reconhecível | Não invalida cliente; apenas fecha/reabre modal |
| `Quiz.handleSubmit` | Envio do quiz público | Cria um `Cliente` como lead | Nenhuma deduplicação por e-mail/telefone/documento | **Médio/alto**: duplicidade, spam e PII em rota pública | Nenhuma |
| Cadastro de contrato novo em `ContratoModal.onSubmit` | Salvar novo contrato | Cria `Contrato`, sincroniza `Cliente` e chama `createFinancialScheduleForContract` | Código é calculado a partir de leitura limitada a 500; cronograma casa parcelas por posição | **Alto**: contrato pode existir sem cronograma completo; não há transação | Invalida antes da criação posterior do cronograma financeiro |
| `createFinancialScheduleForContract` | Após contrato novo | Cria/atualiza parcelas sem ciclo, sincroniza cada uma e exclui excedentes | Upsert por posição no array; sem chave natural/idempotency key | **Alto** | Nenhuma interna |
| `createCycleFlowFromContract` | `GerarCicloDialog`, `CicloModal` novo e `useOpenContractCycleMutation` | Upsert de ciclo; tarefas; peças; parcelas; métricas; status do cliente | Ciclo por `contrato_id + mes_referencia`; tarefas/peças por existência no ciclo; financeiro por posição | **Alto**: muitas etapas sequenciais sem rollback | Completa somente quando chamado pelo hook; a função isolada não invalida |
| `createTasksForCycle` | Dentro da abertura de ciclo | Até 8 tarefas padrão; opcionalmente exclui todas as atuais | Se há tarefas e `overwrite=false`, retorna as atuais; não valida completude do conjunto | **Alto** no overwrite; **médio** no create parcial | Nenhuma interna |
| `createPiecesForCycle` | Dentro da abertura de ciclo | Peça de vídeos, story, consultoria ou fallback; opcionalmente exclui todas as atuais | Se há qualquer peça e `overwrite=false`, não completa peças faltantes | **Alto** no overwrite; **médio** no lote parcial | Nenhuma interna |
| `upsertFinancialForCycle` | Dentro da abertura de ciclo | Cria/atualiza parcelas do ciclo, sincroniza e exclui excedentes | Match por posição | **Alto** | Nenhuma interna |
| `seedCatalogDefaults` | Confirmação na página Catálogo | Exclui/inativa legados; atualiza/cria todos os itens padrão | Busca por slug, slug legado ou nome | **Alto** para exclusão/referências; lote pode ficar parcial | Hook invalida apenas catálogo |
| `GerarCobrancasDialog.handleConfirm` | Confirmação manual no contrato | Reaplica o cronograma derivado do contrato | Reconciliação centralizada no backend: preserva baixas/histórico, remove somente cobranças automáticas obsoletas e cria o saldo substituto | **Médio**: mutação financeira sensível, protegida por tenant, vínculo contratual e testes de substituição/baixa/estorno | Refetch da página de contratos |
| `GerarPecasDialog.handleConfirm` | Confirmação na tela de ciclos | Gera peças unitárias conforme quantidades/flags do catálogo | Deduplicação apenas por nome dentro do ciclo | **Médio**: lote parcial e campo fora do schema | Não atualiza query de peças |
| `GerarTarefasPecaDialog.handleConfirm` | Confirmação no board de peças | Gera tarefas por tipo de peça | Deduplicação por título + `produto=nome_peca` dentro do ciclo | **Médio**: lote parcial e enum incompatível | Refetch não inclui tarefas |
| `getOrCreateConversa`, `archiveAndNew`, `createNewConversa` | Inicialização e botões de chats | Criam/arquivam `ConversaIA` | `getOrCreate` faz consulta prévia, sem garantia atômica | **Baixo/médio**: conversas ativas duplicadas | Estado local/sidebar |
| `saveMessage` + `updateConversa` | Cada mensagem de Roteiros, Propostas e Central IA | Cria `MensagemIA` e atualiza resumo/metadados de `ConversaIA` | Ordem calculada no cliente; sem idempotency key | **Médio**: ambas as promises costumam ignorar erro | Nenhuma |
| `executeAction` | Blocos produzidos pela LLM na Central IA | CRUD dinâmico em 8 entidades e tentativa de log em conversa/mensagem | Nenhuma idempotência; valida apenas entidade e presença de ID para update/delete | **Alto** | Invalidação global feita pelo componente chamador |
| `registrarAcaoIA` | Nenhum chamador encontrado | Criaria `RegistroIA` | Não aplicável no estado atual | **Médio**: falha silenciosa deixaria a ação sem auditoria | Nenhuma |

Há sobreposição de responsabilidade em dois pontos importantes:

1. cobranças podem ser criadas tanto por `createFinancialScheduleForContract`/`upsertFinancialForCycle` quanto por `GerarCobrancasDialog`, com regras e chaves de deduplicação diferentes;
2. peças podem ser geradas por `createPiecesForCycle` ou `GerarPecasDialog`, com granularidade e payloads diferentes.

Essa duplicidade deve ser resolvida por comandos canônicos antes de trocar os chamadores; apenas mover as chamadas para arquivos de serviço manteria o comportamento divergente.

## 6. Exclusões físicas encontradas

Há 14 pontos de chamada `.delete`, todos físicos no SDK Base44:

| Entidade / origem | Situação | Dependências não protegidas |
|---|---|---|
| `Contrato` · hook de contratos | Exclusão manual | Ciclos, financeiro, tarefas e peças indiretas |
| `Cliente` · hook de clientes | Exclusão manual | Contratos, ciclos, tarefas, peças, financeiro e trabalhos |
| `CicloMensal` · tela de ciclos | Exclusão manual | Tarefas, peças, financeiro e conversas |
| `Tarefa` · tela de tarefas | Exclusão manual | Dependências de tarefas e métricas do ciclo; métricas são recalculadas, referências não |
| `PecaConteudo` · hook de peças | Exclusão manual | Conversas IA, mensagens indiretas e eventuais tarefas relacionadas |
| `Financeiro` · tela | Exclusão manual | Histórico de cobrança/pagamento e comprovantes |
| `Catalogo` · hook | Exclusão manual | Contratos e ciclos com IDs string |
| `Trabalho` · tela | Exclusão manual | Publicação no site |
| `Financeiro` · dois geradores | Exclusão automática de excedentes | Histórico financeiro; falhas individuais absorvidas |
| `Tarefa` · overwrite de ciclo | Exclusão automática em lote | Histórico de execução e dependências |
| `PecaConteudo` · overwrite de ciclo | Exclusão automática em lote | Conversas/roteiros e referências |
| `Catalogo` · seed | Exclusão automática de legados | Contratos/ciclos existentes |
| Entidade dinâmica · Central IA | Exclusão confirmada pela UI/prompt | Qualquer dependência das 8 entidades permitidas |

`ConversaIA.deleteConversa` não é exclusão física: grava `status="excluida"`. Nenhuma das exclusões físicas faz verificação referencial completa, snapshot para recuperação ou auditoria obrigatória.

## 7. Lacunas transversais confirmadas

### 7.1 Contrato de dados divergente

| Escrita | Campos/valores enviados | Situação no schema atual |
|---|---|---|
| Formulário de peça | `descricao`, `orcamento`, `tarefa_id` | Ausentes de `PecaConteudo.jsonc` |
| Roteiros IA | `roteiros_ia`, `status_roteiro` | Ausentes de `PecaConteudo.jsonc` |
| Gerador de peças do ciclo | `contrato_id` | Ausente de `PecaConteudo.jsonc` |
| Formulário de tarefa | `descricao`, `orcamento`, `dependencias` | Ausentes de `Tarefa.jsonc` |
| Formulário de tarefa | status `aprovacao` e `publicacao`, expostos por `TASK_STATUS_OPTIONS` | Ausentes do enum `Tarefa.status`; os mesmos termos existem em `Tarefa.tipo` |
| Gerador de tarefas por peça | `tipo="producao"` em templates de card/story | Ausente do enum `Tarefa.tipo` |

Antes de centralizar essas escritas, deve-se decidir se cada campo é oficial, legado ou erro de modelagem. Esta análise **não** recomenda alterar schemas sem levantamento dos dados já persistidos e dos consumidores.

### 7.2 Operações compostas não atômicas

- Não existe transação envolvendo ciclo, tarefas, peças, financeiro e cliente.
- Lotes são loops de `create/update` sequenciais; uma falha não reverte passos anteriores.
- Exclusões de overwrite/excedentes usam `Promise.allSettled`, então falhas individuais são deliberadamente ignoradas.
- Não há `idempotencyKey`, `requestId` persistido ou registro de etapas concluídas.
- Diversos algoritmos usam listas limitadas a 500, o que pode fazer deduplicação, métricas e upserts operarem sobre um subconjunto silencioso.

### 7.3 Autorização

- O cliente Base44 é inicializado com `requiresAuth: false`; a rota privada React não é fronteira de autorização.
- `Cliente.create`, `Contrato.create`, `CicloMensal.create`, `Tarefa.create`, `PecaConteudo.create`, `ConversaIA.create`, `MensagemIA.create` e `RegistroIA.create` não têm condição de RLS declarada no schema.
- `Trabalho` não declara RLS.
- `createClientDriveFolder` só exige que exista algum usuário autenticado antes de usar service role; não valida admin, responsável ou permissão sobre o cliente solicitado.
- `executeAction` depende de RLS/SDK e de instruções ao modelo, mas não aplica a matriz de `ia-security.js` nem uma política server-side.

### 7.4 Cache e consistência de leitura

- Há dois modelos concorrentes: TanStack Query nos hooks compartilhados e `load()` manual em páginas antigas.
- Operações internas de `nextos.js` não declaram quais queries afetam; cada chamador precisa lembrar de invalidar.
- O cronograma financeiro criado depois de um contrato novo ocorre após a invalidação do hook de contrato.
- O gerador de tarefas por peça não refaz/invalida a query de tarefas.
- O gerador de peças da página de ciclos não atualiza a query de peças.
- Escritas de roteiro e pasta Drive não invalidam as queries dos registros alterados.
- A Central IA invalida todas as queries, solução abrangente porém cara e sem precisão.

### 7.5 Tratamento de erros

- Vários fluxos não usam `try/finally`; uma falha pode manter botões em estado de “salvando”.
- Persistência de conversas/mensagens usa frequentemente `.catch(() => {})`.
- Escritas de roteiro capturam erro, registram no console e mantêm sucesso visual/local.
- O log da Central IA e `registrarAcaoIA` falham sem impedir a operação principal.
- Não há erro padronizado, código estável, indicação de retry ou descrição de falha parcial.

## 8. Estado atual da auditoria

O Next OS possui duas tentativas de histórico, mas nenhuma cobre o conjunto das mutações:

1. `src/lib/registroIA.js` sabe criar `RegistroIA`, mas não há imports/chamadores encontrados. Portanto, no snapshot atual, ele não audita nenhuma operação real.
2. `logActionToHistory` grava uma `MensagemIA` em uma conversa chamada `Log Central IA`. Esse log:
   - é acionado somente quando `executeAction` retorna sucesso;
   - não registra o payload completo, dados anteriores ou dados posteriores;
   - não é obrigatório, porque qualquer erro é ignorado;
   - não usa a entidade `RegistroIA`;
   - não cobre CRUD manual, automações de ciclo/financeiro, quiz, Drive ou conteúdo IA.

Mesmo se o helper existente fosse ligado a todos os fluxos, o enum `RegistroIA.tipo_acao` não representa CRUD de cliente, contrato, catálogo, trabalho e outras intenções; essas ações cairiam genericamente em `outro` até que a política e o modelo de auditoria fossem definidos.

Conclusão: atualmente não existe trilha de auditoria confiável para as mutações de negócio. A coluna “Auditoria?” do inventário define a política recomendada, mas este documento não cria `EventoSistema`, não altera `RegistroIA` e não propõe mudança de entidade nesta etapa.

## 9. Estrutura mínima proposta para serviços e comandos

A menor estrutura útil deve separar acesso ao SDK, regra de domínio e orquestração, sem reescrever telas de uma vez:

```text
src/
├── services/
│   ├── core/
│   │   ├── command-result.js       # contrato Result e metadados
│   │   ├── service-error.js        # códigos e normalização de erros
│   │   ├── audit-port.js           # interface; sem criar entidade nova
│   │   └── query-effects.js        # chaves afetadas por comando
│   ├── base44/
│   │   └── entity-gateway.js       # único adaptador frontend autorizado a usar base44.entities.*
│   ├── clientes/cliente.service.js
│   ├── catalogo/catalogo.service.js
│   ├── contratos/contrato.service.js
│   ├── financeiro/financeiro.service.js
│   ├── ciclos/ciclo.service.js
│   ├── producao/tarefa.service.js
│   ├── producao/peca.service.js
│   ├── portfolio/trabalho.service.js
│   └── ia/conversa.service.js
└── commands/
    ├── command-registry.js         # allowlist explícita; nunca entidade/payload arbitrários
    ├── clientes/
    ├── catalogo/
    ├── contratos/
    ├── financeiro/
    ├── ciclos/
    ├── producao/
    ├── portfolio/
    └── ia/
```

Responsabilidades mínimas:

- **Gateway Base44:** encapsular somente `get/list/filter/create/update/delete`; não conter regra de negócio.
- **Services de entidade:** validar payload canônico, normalizar campos, buscar estado anterior, aplicar verificação referencial e executar uma escrita de entidade.
- **Commands:** representar intenção de negócio e coordenar múltiplos services, autorização, idempotência, auditoria e efeitos de query.
- **Adapter de UI:** transformar `CommandResult` em toast/estado e invalidar as chaves retornadas; services não devem importar React nem TanStack Query.
- **Registry:** expor apenas comandos nomeados à Central IA. O modelo nunca deve escolher diretamente entidade + operação + payload.

Para comandos críticos e ações da Central IA, a fronteira confiável deve futuramente ser server-side. A primeira migração pode introduzir as interfaces no frontend para reduzir chamadas diretas, mas isso não substitui autorização no backend.

## 10. Padrão proposto de comandos

### 10.1 Nome e entrada

Usar verbo de negócio + objeto, evitando CRUD genérico quando houver intenção específica:

- `CriarTrabalho`, `AtualizarTrabalho`, `ExcluirTrabalho`;
- `CadastrarCliente`, `AtualizarCliente`, `CriarPastaDriveCliente`;
- `CriarContrato`, `AtualizarContrato`, `EncerrarContrato`;
- `GerarCronogramaFinanceiroContrato`, `MarcarCobrancaComoPaga`;
- `AbrirCicloMensal`, `RecalcularCiclo`, `GerarTarefasDoCiclo`, `GerarPecasDoCiclo`;
- `PublicarPeca`, `SalvarRoteirosGerados`;
- `ArquivarConversa`.

Envelope mínimo de entrada:

```js
{
  command: "AbrirCicloMensal",
  payload: { contractId, monthRef, dueDate, overwrite: false },
  context: {
    actorId,
    actorEmail,
    source: "ui" | "automation" | "ia",
    requestId,
    idempotencyKey,
    confirmedAt: null
  }
}
```

Regras do handler:

1. validar nome do comando pelo registry e payload pelo schema do comando;
2. autorizar ator/origem e exigir confirmação verificável para ações sensíveis;
3. carregar os registros necessários e guardar snapshot dos dados afetados;
4. executar services em etapas explícitas;
5. quando não houver transação, parar na primeira falha e retornar etapas concluídas/pendentes e ação de compensação;
6. gravar auditoria obrigatória antes de declarar sucesso para comandos auditáveis;
7. retornar chaves de query afetadas, sem invalidá-las dentro da camada de domínio.

Não deve existir um comando público equivalente a `executeAction({ entity, operation, data })`. A Central IA deve mapear intenções para comandos permitidos, por exemplo `CriarTarefa`, e cada comando deve ter seu próprio schema e política.

### 10.2 Exclusões

- Exclusão lógica/arquivamento deve ser preferida quando o schema já comportar o estado, como `ConversaIA`.
- Exclusão física deve ter comando nominal explícito (`ExcluirClienteDefinitivamente`), checagem de dependentes, confirmação, snapshot, auditoria e retorno das consequências.
- Overwrites não devem excluir o lote inteiro antes de validar tudo que será recriado. Preparar plano/diff, validar e só então aplicar ou compensar.

## 11. Padrão de retorno e tratamento de erro

### 11.1 Sucesso

```js
{
  ok: true,
  data: { id, entity, record },
  meta: {
    command: "AtualizarTrabalho",
    requestId,
    auditId: null,
    affectedQueryKeys: [["next-os", "trabalhos"]],
    warnings: [],
    completedSteps: ["validate", "update", "audit"]
  }
}
```

`auditId` pode permanecer `null` enquanto não houver adaptador de auditoria aprovado; a política do comando deve indicar se isso bloqueia ou não o sucesso. Para comandos de alto risco, a recomendação é não declarar sucesso sem auditoria persistida.

### 11.2 Falha

```js
{
  ok: false,
  error: {
    code: "DEPENDENCY_EXISTS",
    message: "O cliente possui contratos e não pode ser excluído.",
    fieldErrors: null,
    retryable: false
  },
  meta: {
    command: "ExcluirClienteDefinitivamente",
    requestId,
    completedSteps: ["validate", "load-dependencies"],
    failedStep: "delete",
    partial: false,
    compensationRequired: false
  }
}
```

Códigos mínimos estáveis:

- `VALIDATION_ERROR`;
- `UNAUTHORIZED` / `FORBIDDEN`;
- `NOT_FOUND`;
- `CONFLICT`;
- `DEPENDENCY_EXISTS`;
- `CONFIRMATION_REQUIRED`;
- `DUPLICATE_COMMAND`;
- `PARTIAL_FAILURE`;
- `AUDIT_FAILURE`;
- `BASE44_ERROR`;
- `EXTERNAL_SERVICE_ERROR`.

Services podem lançar `ServiceError` internamente; somente o executor de comandos deve capturar, normalizar e devolver `CommandResult`. A UI não deve interpretar texto livre do SDK para decidir comportamento.

## 12. Primeiro módulo recomendado para migração

### Piloto: `Trabalho` / Portfólio

É o melhor primeiro módulo porque:

- possui apenas três pontos de escrita, todos concentrados em uma tela;
- o CRUD é simples e não participa das orquestrações ciclo/contrato/financeiro;
- permite validar gateway, commands, `CommandResult`, política de exclusão, auditoria e chaves de query com mudança pequena e reversível;
- não exige resolver de imediato os campos divergentes de `Tarefa`/`PecaConteudo`;
- oferece um teste visível de efeito público (`visivel_no_site` e `destaque_home`).

Pré-condição do piloto: confirmar a política de acesso de `Trabalho`, pois o schema não declara RLS. A camada frontend melhora organização e consistência, mas não corrige sozinha a autorização.

Comandos do piloto:

1. `CriarTrabalho`;
2. `AtualizarTrabalho`;
3. `ExcluirTrabalhoDefinitivamente`, com verificação/confirmação/auditoria;
4. opcionalmente, separar depois `PublicarTrabalho` para dar semântica própria à visibilidade.

Critério de saída: zero uso de `base44.entities.Trabalho.create/update/delete` fora do gateway/service, retorno padronizado, query de trabalhos atualizada e comportamento visual preservado.

## 13. Ordem recomendada de migração

| Ordem | Módulo | Motivo e limite da etapa |
|---:|---|---|
| 0 | Núcleo mínimo | Criar gateway, resultado, erro, efeitos de query, audit port e registry sem mudar regras de negócio |
| 1 | **Trabalho / Portfólio** | Piloto pequeno para validar o padrão completo |
| 2 | **Catálogo** | Centralizar CRUD, visibilidade e um único comando de sincronização; adicionar checagem de contratos/ciclos antes de exclusão |
| 3 | **Clientes / CRM** | Unificar formulário, quiz, status derivado e pasta Drive; tratar PII, deduplicação, autorização e invalidações |
| 4 | **Contratos + Financeiro** | Migrar juntos porque contrato novo gera parcelas e altera cliente; escolher um algoritmo canônico de cobranças antes do corte |
| 5 | **CicloMensal** | Centralizar abertura/recalculo/exclusão e introduzir resultado de etapas para a orquestração não atômica |
| 6 | **Tarefa + PecaConteudo** | Migrar CRUD, geradores, overwrite, publicação e roteiros; primeiro resolver oficialmente os campos/enums divergentes |
| 7 | **ConversaIA + MensagemIA** | Substituir o service atual por commands, retirar erros silenciosos e definir retenção/arquivamento sem auditar cada mensagem comum |
| 8 | **Central IA** | Remover CRUD dinâmico e permitir somente commands já migrados no registry, com validação, autorização, confirmação e auditoria obrigatória |

A Central IA aparece por último na migração funcional porque depende dos commands canônicos dos demais módulos. Como contenção de risco, até essa etapa ela não deve receber novos tipos de ação; o executor atual deve ser tratado como ponto crítico conhecido.

## 14. Critérios de conclusão da futura migração

- nenhuma tela, hook, helper ou função de IA importa `base44.entities.*` para escrever diretamente;
- toda intenção de negócio passa por command nomeado e schema específico;
- nenhuma exclusão física ocorre sem checagem de dependentes, confirmação e auditoria;
- comandos compostos têm idempotência e relatam falha parcial/compensação;
- os dois geradores concorrentes de financeiro e os dois de peças foram unificados por intenção;
- `affectedQueryKeys` é definido pelo comando e aplicado pelo adapter de UI;
- a Central IA não aceita entidade/operação/payload arbitrários;
- os campos divergentes foram classificados antes de qualquer alteração de schema Base44;
- build, lint e testes de fluxo são executados a cada módulo migrado.

## 15. Limites desta análise

- Nenhum registro real do ambiente Base44 foi consultado ou alterado.
- Não foi inferida compatibilidade de campos fora do schema a partir do comportamento da plataforma; eles foram classificados como risco.
- Não foi criado `EventoSistema`, MCP, função, serviço, command, teste ou dependência.
- Este documento descreve o estado estático do commit/worktree analisado; automações configuradas apenas no painel Base44 e ausentes do repositório não podem ser enumeradas por esta inspeção.

## 16. Validação executada

Foram tentados, sem instalar dependências:

```text
npm run build
npm run lint
```

Ambos ficaram **inconclusivos** porque o shell não possui `npm` disponível no `PATH`; os scripts não chegaram a iniciar Vite ou ESLint. Erro comum:

```text
npm : O termo 'npm' não é reconhecido como nome de cmdlet, função,
arquivo de script ou programa operável.
```

Essa limitação é do ambiente e não indica aprovação nem reprovação do código. A validação estrutural deste documento confirmou 70 linhas numeradas, sem lacunas/duplicidades, e referência aos 70 pontos de chamada encontrados pela busca estática.
