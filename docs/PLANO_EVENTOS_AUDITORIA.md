# Plano de eventos e auditoria do Next OS

Data da análise: 13/07/2026  
Estado analisado: `HEAD 8a1b619`  
Natureza: análise e plano; nenhuma entidade, permissão, função, serviço, comando ou dado real foi alterado.

## 1. Decisão executiva

A opção mais segura é **não ampliar `RegistroIA` para transformá-la na auditoria universal**. Em uma etapa futura e expressamente autorizada, o Next OS deve criar uma entidade separada, `EventoSistema`, com escrita append-only por uma fronteira backend confiável.

Motivos principais:

- `RegistroIA` representa ações de IA e automações, não todas as mutações do sistema;
- seus enums de ação e origem não cobrem CRUD, usuário, agente e função backend;
- sua RLS atual permite criação e leitura sem condição declarada e permite update/delete por admin;
- o helper atual grava no frontend, não captura snapshots e converte falha de auditoria em `null`;
- a tela atual é um histórico de IA limitado aos 500 registros mais recentes e exibe snapshots brutos;
- ampliar a entidade misturaria um histórico legado com uma trilha que terá PII, dados contratuais e financeiros, além de exigir mudança incompatível de semântica, RLS e interface.

`RegistroIA` deve permanecer como legado até existir uma migração aprovada. `EventoSistema` não deve ser criada nesta tarefa.

O primeiro piloto recomendado continua sendo **Trabalho / Portfólio**, porque já possui service e commands próprios, tem somente três mutações CRUD, concentra a UI em uma tela e não participa das orquestrações de contrato, ciclo e financeiro. O piloto só deve começar depois de aprovar a nova entidade, a fronteira backend e a política de acesso de `Trabalho`, cujo schema atual não declara RLS.

## 2. Escopo, fontes e limites

Foram lidos integralmente:

- `AGENTS.md`;
- `docs/NEXT_OS_CONTEXT.md`;
- `docs/MAPEAMENTO_MUTACOES.md`;
- `.agents/skills/nextos-alteracao-segura/SKILL.md`.

Também foram analisados estaticamente:

- `base44/entities/RegistroIA.jsonc` e os schemas relacionados;
- `src/lib/registroIA.js` e `src/lib/ia-security.js`;
- `src/pages/os/OSRegistroIA.jsx`, sua rota e navegação;
- os históricos de conversa de Roteiros, Propostas e Central IA;
- todos os arquivos atuais de `src/services/` e `src/commands/`;
- os consumidores desses commands, `src/lib/nextos.js`, `src/hooks/next-os/useNextOS.js`, a Central IA e as funções backend.

Não foram consultados registros reais, configurações do painel Base44, logs de produção ou automações que não estejam versionadas no repositório. Portanto, o plano não afirma que capacidades transacionais, filas ou índices existam na plataforma; isso deverá ser validado antes da implementação.

`docs/MAPEAMENTO_MUTACOES.md` é a baseline anterior à primeira centralização, criada no commit `a3b6e0b`. Ela continua válida como inventário de origens, dependências e riscos, mas não como contagem literal de chamadas SDK no `HEAD`: o código atual já encaminha as oito entidades de negócio por services e commands.

## 3. Estado atual de `RegistroIA`

### 3.1 Schema

| Campo atual | Situação para auditoria universal |
|---|---|
| `tipo_acao` | Parcial. O enum descreve ações de IA, como `gerar_roteiro` e `criar_ciclo`, mas não `create`, `update` e `delete` universais. |
| `origem` | Parcial. Só aceita `ia`, `automacao` e `manual_assistido`. |
| `entidade_afetada` | Reutilizável como conceito de entidade. |
| `registro_id` | Reutilizável. |
| `registro_nome` | Útil para leitura humana e especialmente após exclusão. |
| `descricao` | Útil como resumo, mas não substitui ação e comando canônicos. |
| `dados_antes` | Parcial. É texto JSON sem schema, canonicalização, redaction ou limite explícito. |
| `dados_depois` | Parcial, pelos mesmos motivos. |
| `status` | Parcial. Mistura ciclo da ação (`executado`, `pendente`, `erro`, `cancelado`) e não representa separadamente resultado da operação, entrega da auditoria e processamento por agente. |
| `precisa_aprovacao` | Útil para ações assistidas. |
| `aprovado_por` | Parcial. Falta ID confiável, papel, instante e identificador da confirmação. |
| `usuario_solicitante` | Parcial. É uma string fornecida pelo chamador, sem identidade forte. |
| `observacoes` | Campo auxiliar útil, mas livre e potencialmente sensível. |
| `erro_detalhes` | Útil se sanitizado; hoje pode receber texto sensível. |

Somente `tipo_acao`, `origem` e `descricao` são obrigatórios. Assim, um registro pode existir sem entidade, ID, ator ou snapshots.

A tela usa o metadado implícito `created_date`, mas o schema não declara quando o fato ocorreu. Em retries e entregas atrasadas, data de criação do evento e data da mutação podem ser diferentes.

### 3.2 RLS e imutabilidade atuais

Em `base44/entities/RegistroIA.jsonc`:

- `create: {}` e `read: {}` não têm condição declarada;
- `update` e `delete` são permitidos a admin.

Logo, `RegistroIA` não é append-only. Um admin pode alterar ou apagar registros, e a criação direta pelo frontend permite eventos autorrelatados. Essa política é incompatível com snapshots universais contendo PII, contratos e financeiro.

### 3.3 Helper atual

`src/lib/registroIA.js`:

- não possui consumidor encontrado no estado atual;
- chama `base44.entities.RegistroIA.create` diretamente no frontend;
- não deriva o usuário autenticado nem separa solicitante de executor;
- não lê o registro antes de update/delete e não confirma o estado persistido depois;
- serializa objetos sem allowlist ou mascaramento;
- faz a serialização fora do `try`, então um valor não serializável pode lançar antes do tratamento;
- trata valores falsy como snapshot vazio;
- em `registrarErroIA`/`registrarCancelamentoIA`, `extra` é aplicado por último e pode sobrescrever o `status` pretendido;
- sem `tipo_acao` e sem descrição, define `tipo_acao = "outro"`, mas pode deixar `descricao` indefinida apesar de obrigatória;
- imprime erro no console e retorna `null`, sem retry, alerta ou estado de falha tipado.

Há ainda incompatibilidade entre `IA_ACTIONS` e o enum `RegistroIA.tipo_acao`. Chaves válidas para `ia-security.js`, como `gerar_legenda`, `sugerir_prioridade`, `gerar_resumo_dia`, `analisar_gargalos` e `atualizar_descricao`, não existem no schema. Se o enum for aplicado, o helper absorve a rejeição e devolve `null`.

### 3.4 Telas e outros históricos

`src/pages/os/OSRegistroIA.jsx`:

- carrega apenas os 500 registros mais recentes;
- filtra e calcula estatísticas somente sobre esse lote no cliente;
- não tem paginação, busca por `registro_id`, comando ou `correlation_id`;
- exibe `dados_antes`, `dados_depois` e erros sem mascaramento;
- está em uma rota privada, mas não possui gate de papel próprio; a RLS é a fronteira efetiva.

Os históricos de Roteiros, Propostas e Central IA persistem `ConversaIA` e `MensagemIA`. Eles são históricos de conversa, não auditoria de sistema.

`logActionToHistory`, em `src/features/os/centralIA/centralIAActions.js`, cria uma conversa `Log Central IA` e mensagens JSON, mas:

- só é chamado após execuções bem-sucedidas;
- não guarda payload, antes/depois, comando ou correlação;
- não alimenta `RegistroIA`;
- absorve qualquer falha em um `catch` vazio.

Portanto, atualmente não existe uma trilha universal confiável.

## 4. Centralização existente no código atual

O padrão predominante já é:

```text
UI / hook / orquestrador -> command nomeado -> service de entidade -> SDK Base44
```

### 4.1 Services e commands existentes

| Entidade | Service | Commands atuais |
|---|---|---|
| `Catalogo` | `src/services/catalogo/catalogo.service.js` | criar, atualizar e excluir produto/oferta |
| `CicloMensal` | `src/services/ciclos/ciclo.service.js` | criar, atualizar e excluir ciclo |
| `Cliente` | `src/services/clientes/cliente.service.js` | criar, atualizar e excluir cliente |
| `Contrato` | `src/services/contratos/contrato.service.js` | criar, atualizar e excluir contrato |
| `Financeiro` | `src/services/financeiro/financeiro.service.js` | criar, atualizar, excluir e marcar como pago |
| `Trabalho` | `src/services/portfolio/trabalho.service.js` | criar, atualizar e excluir trabalho |
| `PecaConteudo` | `src/services/producao/peca.service.js` | criar, atualizar, excluir, alterar publicação e salvar roteiros |
| `Tarefa` | `src/services/producao/tarefa.service.js` | criar, atualizar, excluir, concluir e reabrir |

Os services atuais são wrappers de `create/update/delete` com normalização de erro. Eles ainda não possuem `getById`, captura de estado anterior, política de snapshot ou auditoria.

Os commands retornam `commandSuccess`/`commandFailure`, mas não recebem contexto de ator/origem, não propagam `correlation_id`, não possuem idempotência e não devolvem metadados de auditoria no sucesso. Os executores são duplicados por módulo e ainda não existe executor comum, audit port, gateway único ou registry de comandos.

`src/lib/nextos.js` já usa os commands nas orquestrações de cliente, ciclo, tarefas, peças, catálogo e financeiro. Porém, cada subcomando é independente e não compartilha correlação. Fluxos compostos e `Promise.allSettled` continuam capazes de produzir resultado parcial sem uma visão consolidada.

Peças transversais já existentes:

- `src/api/base44Client.js`: singleton técnico que ainda expõe todo o SDK;
- `src/services/core/service-error.js`: normaliza falhas para `ServiceError`/`BASE44_ERROR`;
- `src/services/core/command-result.js`: resultado `{ success, data, error }` e `unwrapCommandResult`, sem `meta`;
- `src/hooks/next-os/queryKeys.js`: chaves de cache das oito entidades;
- `src/hooks/next-os/useNextOS.js`: consultas e mutations centralizadas de contratos, peças, catálogo e clientes;
- páginas de Financeiro, Ciclos, Tarefas e Trabalhos e dialogs de cobranças/peças/tarefas: ainda orquestram commands diretamente;
- `src/features/os/roteiros/roteiroAgent.js` chama a função `generateRoteiroIA`; essa função autentica e chama IA, mas não grava entidade Base44 no código analisado.

Esses componentes devem ser preservados durante o piloto. Auditoria não deve ser usada como pretexto para migrar simultaneamente `load()` manual, cache ou toda a orquestração de UI.

### 4.2 Escritas ainda fora dessa fronteira

No estado analisado, há 35 chamadas diretas `base44.entities.*.create/update/delete` no frontend: 24 nos oito services CRUD, dez em conversas/mensagens e uma em `RegistroIA`. Há ainda um update service-role no backend. Assim, as chamadas SDK de negócio estão concentradas nos services, mas ainda existem exceções:

- `src/features/os/roteiros/conversaIAService.js` grava `ConversaIA` e `MensagemIA` diretamente;
- `logActionToHistory` grava as mesmas entidades diretamente;
- `src/lib/registroIA.js` grava `RegistroIA` diretamente;
- `base44/functions/createClientDriveFolder/entry.ts` faz update de `Cliente` com service role por um adapter local.

A Central IA chama commands explícitos por entidade, o que é melhor que o despacho SDK direto anterior. Mesmo assim, ainda recebe da LLM uma combinação genérica de entidade, operação e payload, sem schema próprio por intenção, e o dispatcher possui caminhos de exclusão para as oito entidades. `checkActionPermission` não possui chamador encontrado, e o prompt declara `CicloMensal` somente leitura enquanto o dispatcher permite seu CRUD. Prompt e confirmação na UI não substituem autorização server-side.

## 5. Ampliar `RegistroIA` versus criar a entidade `EventoSistema`

| Critério | Ampliar `RegistroIA` | Criar `EventoSistema` no futuro |
|---|---|---|
| Semântica | Mistura IA, aprovação e CRUD universal | Separa fatos de sistema do histórico legado de IA |
| Compatibilidade | Exige ampliar enums, helper, tela e RLS de uma vez | Permite contrato novo e versionado |
| Segurança | Herda create/read amplos e mutabilidade por admin até migração | Pode nascer backend-only e append-only |
| Dados sensíveis | A tela atual passaria a expor snapshots brutos | Pode ter política de leitura e projeção próprias |
| Migração gradual | Difícil distinguir registros antigos incompletos dos novos | Permite dual-read temporário e corte por módulo |
| Processamento por agente | O `status` atual seria sobrecarregado | Pode usar eventos-filho ou projeção separada |
| Risco operacional | Alto, por mudança de significado em entidade existente | Menor, desde que não haja dual-write silencioso |

**Decisão recomendada:** criar futuramente `EventoSistema`; manter `RegistroIA` como legado, sem considerá-la fonte canônica. Dados antigos só devem ser migrados após inspeção autorizada. Campos inexistentes, como correlação e snapshots, não devem ser inventados no backfill.

## 6. Contrato proposto para `EventoSistema`

O contrato abaixo é uma especificação, não um schema criado. Os nomes seguem o padrão em português já usado nas entidades. Para os snapshots, texto contendo JSON canônico é a opção conservadora em relação aos schemas atuais; limites de tamanho e suporte nativo a objetos devem ser confirmados na Base44 antes da implementação.

### 6.1 Identidade, alvo e tempo

| Campo proposto | Tipo | Regra |
|---|---|---|
| `versao_schema` | number | Obrigatório. Começar em `1`; permite evoluir consumidores. |
| `categoria_evento` | string | Obrigatório: `mutacao`, `comando`, `processamento_agente` ou `seguranca`. |
| `tipo_evento` | string | Obrigatório e estável, por exemplo `registro.criado`, `registro.atualizado`, `registro.excluido`, `comando.falhou`. Deve ser validado por registry, sem depender só de enum rígido da entidade. |
| `entidade` | string | Obrigatório nos eventos de mutação. Usar o nome canônico Base44. |
| `registro_id` | string | Obrigatório quando o registro existe ou existia; pode ficar vazio em create que falhou antes de gerar ID. |
| `registro_nome` | string | Opcional, sanitizado, para leitura humana. |
| `acao` | string | Ação semântica: `create`, `update` ou `delete`. Exclusão lógica usa `delete`. |
| `operacao_persistencia` | string | Operação SDK real. Na exclusão lógica, por exemplo, é `update` enquanto `acao` é `delete`. |
| `modo_exclusao` | string | `nenhuma`, `logica` ou `fisica`. |
| `ocorrido_em` | string date-time | Obrigatório, UTC ISO 8601, gerado no backend no momento do fato. |
| `ambiente` | string | Obrigatório, para não misturar desenvolvimento, homologação e produção. |

O `id` e o `created_date` gerados pela Base44 identificam o registro e o instante de persistência. Eles não substituem `ocorrido_em`.

### 6.2 Ator, origem e comando

| Campo proposto | Tipo | Regra |
|---|---|---|
| `ator_tipo` | string | `usuario`, `anonimo`, `agente` ou `servico`. Visitante do quiz é `anonimo`; não coletar IP/fingerprint sem política aprovada. |
| `ator_id` | string | ID confiável derivado pelo backend, quando disponível. |
| `ator_email` | string | Snapshot do e-mail, quando aplicável; nunca confiar apenas no valor enviado pelo cliente. |
| `ator_papel` | string | Papel no instante da operação. |
| `solicitante_id` | string | Usuário ou serviço que delegou a ação, quando diferente do ator técnico. |
| `origem` | string | Origem imediata: `usuario`, `central_ia`, `automacao`, `agente` ou `funcao_backend`. |
| `origem_raiz` | string | Primeiro gatilho da cadeia causal; permanece estável nos comandos filhos. |
| `canal` | string | Subtipo sanitizado, como `ui_os`, `quiz_publico` ou nome da integração. |
| `executor_tipo` | string | Canal técnico, por exemplo `command_backend`, `funcao_backend`, `agente` ou `automacao`. |
| `executor_nome` | string | Nome estável do componente, função, automação ou agente. |
| `comando` | string | Obrigatório nos eventos de mutação/comando: intenção nominal, como `AtualizarTrabalho`, não apenas `update`. |
| `comando_versao` | string | Recomendado para mudanças de regra sem perder interpretação histórica. |

### 6.3 Correlação, resultado e snapshots

| Campo proposto | Tipo | Regra |
|---|---|---|
| `correlation_id` | string | Obrigatório. Agrupa todo o fluxo originado por uma solicitação. |
| `causation_id` | string | ID do evento/comando que causou este fato. |
| `command_execution_id` | string | Identifica uma execução específica dentro da correlação. |
| `request_id` | string | ID da requisição de entrada, quando houver. |
| `idempotency_key` | string | Evita duplicidade em retry; validada no executor, não apenas registrada. |
| `sequencia` | number | Ordem de uma etapa em operação composta. |
| `resultado` | string | `sucesso`, `falha`, `parcial`, `bloqueado` ou `cancelado`. |
| `dados_antes` | string JSON | Snapshot canônico e sanitizado imediatamente anterior. Create usa JSON `null`. |
| `dados_depois` | string JSON | Snapshot canônico e sanitizado persistido. Delete usa JSON `null`. |
| `campos_alterados` | string JSON | Array de caminhos alterados, calculado dos snapshots sanitizados. |
| `hash_antes` / `hash_depois` | string | Opcionais. Para PII/valores previsíveis, usar HMAC com chave protegida e rotacionável, nunca hash simples sujeito a dicionário. |
| `politica_redacao_versao` | string | Obrigatório para interpretar o que foi omitido/mascarado. |
| `snapshot_truncado` | boolean | Informa explicitamente perda por limite. Truncamento silencioso é proibido. |
| `snapshot_ausente_motivo` | string | Obrigatório quando um snapshot esperado não pôde ser obtido; nunca substituir ausência por string vazia. |
| `payload_ref` | string | Opcional. Referência opaca a snapshot restrito criptografado com ciclo de vida próprio; nunca URL pública. |
| `erro_codigo` | string | Código estável e sanitizado. |
| `erro_mensagem` | string | Mensagem segura; não armazenar objeto de erro, headers ou stack completos. |
| `metadados` | string JSON | Somente allowlist; não é depósito de payload arbitrário. |

Em create/delete bem-sucedido, o lado inexistente é o texto JSON canônico `"null"`. Snapshot indisponível é campo ausente/nulo acompanhado de `snapshot_ausente_motivo`; não confundir com o registro inexistente nem usar string vazia.

Para aprovação sensível, acrescentar `confirmacao_id`, `confirmado_por`, `confirmado_em`, `confirmacao_expira_em`, vínculo a comando/registro/correlação e HMAC do payload normalizado. A confirmação é de uso único, vinculada ao ator e consumida atomicamente no backend; um boolean vindo da UI não basta e não protege contra replay/TOCTOU.

### 6.4 Invariantes condicionais

| Categoria | Campos mínimos adicionais |
|---|---|
| Mutação concluída | entidade, registro, ação, operação de persistência, snapshots, comando, ator/origens, correlação, data e resultado |
| Comando falho/bloqueado | comando, ator/origens, correlação, resultado e erro; entidade/registro/snapshot quando conhecidos |
| Segurança/confirmação | decisão, ator/solicitante, evidência de confirmação, comando, correlação e data; alvo quando aplicável |
| Processamento por agente | `evento_pai_id`, agente/versão/run, status, tentativa, correlação e data; comando é opcional |

O validator backend aplica essas regras. Não repetir a fragilidade atual de exigir só três campos e aceitar evento sem autoria/alvo quando eles deveriam existir.

### 6.5 Processamento por agente sem quebrar imutabilidade

O evento de mutação deve conter:

- `requer_processamento_agente`;
- `agente_destino`, se conhecido.

O agente **não deve atualizar o evento original**. Cada transição deve gerar um evento-filho append-only com:

- `evento_pai_id`;
- `agente_id` e `agente_versao`;
- `agent_run_id`;
- `status_processamento_agente`: `pendente`, `processando`, `processado`, `erro` ou `ignorado`;
- `tentativa`, `processado_em` e erro sanitizado.

O agente envia o receipt a uma API interna; somente o event store backend faz o append. A tela deriva o estado por agente/run, não pelo último filho global.

Se houver workers concorrentes, uma projeção operacional de processamento é necessária para claim/lease atômico, `lease_until`, heartbeat, backoff, máximo de tentativas e dead-letter. Ela pode ser mutável, mas os receipts continuam sendo a fonte auditável. A chave do job é `(evento_pai_id, agente_id, agente_versao)`; cada receipt tem chave própria incluindo `agent_run_id`, tentativa e tipo/status, para que uma transição não bloqueie a seguinte.

### 6.6 Exemplo conceitual

```json
{
  "versao_schema": 1,
  "categoria_evento": "mutacao",
  "tipo_evento": "registro.atualizado",
  "entidade": "Trabalho",
  "registro_id": "<id>",
  "acao": "update",
  "operacao_persistencia": "update",
  "dados_antes": "{\"visivel_no_site\":false}",
  "dados_depois": "{\"visivel_no_site\":true}",
  "campos_alterados": "[\"visivel_no_site\"]",
  "ator_tipo": "usuario",
  "ator_id": "<id-do-usuario>",
  "origem": "usuario",
  "origem_raiz": "usuario",
  "executor_tipo": "command_backend",
  "executor_nome": "AtualizarTrabalho",
  "comando": "AtualizarTrabalho",
  "correlation_id": "<uuid>",
  "command_execution_id": "<uuid>",
  "ocorrido_em": "2026-07-13T12:00:00.000Z",
  "resultado": "sucesso",
  "politica_redacao_versao": "v1"
}
```

Os snapshots reais devem representar a **projeção auditável permitida completa**, não apenas o campo usado neste exemplo. Isso nunca significa copiar integralmente o registro-fonte, segredos ou PII proibida.

## 7. Regra de origem, usuário e executor

`origem` representa o canal/decisor **imediato** da mutação; `origem_raiz` preserva o primeiro gatilho da cadeia; `executor_*` representa o componente técnico. Essa separação evita perder o usuário raiz quando Central IA/agente atuam e evita classificar toda operação server-side como `funcao_backend`.

| Origem | Quando usar | Ator/solicitante | Executor típico |
|---|---|---|---|
| `usuario` | Formulário, botão ou comando direto de uma pessoa; visitante público usa ator `anonimo` | Usuário autenticado ou visitante sem identidade inventada | command backend |
| `central_ia` | A Central IA propôs/executou a decisão imediata | Usuário como solicitante e `origem_raiz`; Central IA como delegada | command permitido pelo registry |
| `automacao` | Scheduler, webhook ou regra determinística tomou a decisão imediata | Service principal e gatilho | automação ou função backend |
| `agente` | Um agente reagiu a evento e decidiu gerar nova alteração | Agente/versão/run; raiz e usuário causador preservados | agente + command backend |
| `funcao_backend` | A própria função originou a decisão por regra interna | Service principal; raiz preservada se houver | nome da função |

Se um usuário clicar em “Criar pasta” e `createClientDriveFolder` executar o update com service role, a origem imediata e a raiz são `usuario`; o executor é `funcao_backend`. Se a mesma função for disparada por evento automático, a origem imediata passa a `automacao`, preservando a raiz disponível.

Na Central IA, também devem ser persistidos o ID da conversa/mensagem, a confirmação e o comando aprovado. O texto livre da conversa não deve ser duplicado no evento.

## 8. Captura correta de dados anteriores e posteriores

### 8.1 Responsabilidades

- O **command** conhece intenção, ator, origem, autorização, confirmação e correlação.
- O **service/repository da entidade** faz a leitura pontual e a mutação.
- O **executor auditável** coordena snapshots, resultado e append.
- O **audit service/event store** sanitiza, serializa e grava; ele não contém regra de negócio.

Os services atuais precisam futuramente de `getById(id)`. Não usar objeto do formulário, cache TanStack ou listas limitadas a 500 como `dados_antes`: podem estar incompletos ou obsoletos.

### 8.2 Create

1. Validar e autorizar o comando.
2. Executar `create`.
3. Usar o registro completo devolvido ou fazer `getById` pelo ID criado.
4. Registrar `dados_antes = null` e `dados_depois = registro persistido sanitizado`.

Se o create falhar antes de gerar ID, emitir evento de comando falho, sem fingir uma criação.

### 8.3 Update

1. Ler `before = getById(id)` imediatamente antes da escrita, na mesma execução backend.
2. Validar existência, permissão e precondições.
3. Normalizar o payload e calcular se existe mudança efetiva.
4. Executar `update`.
5. Obter `after` completo pelo retorno ou nova leitura.
6. Calcular diff sobre versões sanitizadas e anexar o evento.

Quando o diff for vazio, não emitir `registro.atualizado`; opcionalmente registrar um diagnóstico `comando.sem_alteracao`, sem gerar nova reação de agente.

Uma leitura seguida de update no frontend não é atômica e pode perder concorrência. A fronteira backend reduz a janela, mas garantia forte depende de suporte da plataforma a versão/precondição ou transação, que deverá ser confirmado.

### 8.4 Delete

1. Ler o registro completo imediatamente antes.
2. Verificar dependentes, autorização, confirmação e modo de exclusão.
3. Sanitizar o snapshot e persistir um evento imutável `exclusao.solicitada` para **toda** exclusão física.
4. Executar a exclusão.
5. Anexar `registro.excluido` com `dados_antes = snapshot` e `dados_depois = null`, ou `comando.falhou` se a exclusão falhar.

O snapshot de auditoria não deve ser tratado como backup de restauração. Valores proibidos podem estar redigidos; recuperação exige política e armazenamento próprios.

### 8.5 Operações compostas

Na entrada raiz, o backend gera o `correlation_id` quando ele não existir e valida qualquer continuidade recebida de componente confiável. Todos os passos de `createCycleFlowFromContract`, cronogramas, tarefas, peças, sincronizações e exclusões de excedentes reutilizam essa correlação, mas recebem `command_execution_id`, `causation_id` e `sequencia` próprios.

O evento-raiz registra o resultado agregado. Cada registro alterado recebe evento individual. Em falha parcial, o resultado deve listar etapas concluídas, falhas e compensações necessárias; `Promise.allSettled` não pode continuar absorvendo falhas sem refletir isso no retorno.

## 9. Falha de auditoria sem mascarar a operação principal

Não existe garantia universal se a mutação e o append forem duas chamadas independentes no frontend. A solução preferida é executar o command em backend e usar transação com outbox, caso a Base44 suporte essa combinação. Se não suportar, usar eventos de intenção/resultado, retry durável e reconciliação.

Níveis de garantia:

- **forte:** mutation e item de outbox são persistidos atomicamente; o outbox é a fonte autoritativa de reconciliação;
- **intermediária:** intenção é persistida antes de toda exclusão física e o resultado é reconciliado por correlação; ainda há janela em creates/updates;
- **best effort:** append posterior sem outbox. Pode ser útil como log operacional, mas não atende a auditoria universal.

`pending_retry` só pode ser retornado quando uma pendência durável já existe. Se evento e outbox falharem, o estado é `failed`, não “pendente”.

| Momento da falha | Comportamento seguro |
|---|---|
| Antes da mutação, em comando normal | Retornar erro tipado ou usar outbox conforme a política do comando; nunca sumir com a falha. |
| Antes de qualquer exclusão física ou outra ação crítica | Bloquear antes de alterar dados e retornar `AUDIT_UNAVAILABLE`; não apagar sem snapshot/intenção persistida. |
| A mutação principal falhou | Preservar o erro principal e tentar anexar evento de falha. Falha de auditoria aparece como metadado adicional, sem substituir a causa original. |
| A mutação concluiu e o append final falhou | Não devolver “operação falhou”, pois isso induz retry e duplicidade. Retornar sucesso principal com auditoria `pending_retry` somente se o outbox persistiu; caso contrário, `failed`. |
| Não foi possível persistir nem o evento nem a pendência antes da resposta | Retornar `success = true`, `operation_committed = true`, `audit_status = failed`, ID/correlação, warning explícito e instrução para não repetir a mutação. Abrir alerta síncrono. |
| Retries se esgotaram depois da resposta | A resposta original não pode ser alterada. Mover para dead-letter/reconciliação, abrir alerta/incidente e expor o estado por `correlation_id`. |

O `CommandResult` futuro deve manter separados:

```js
{
  success: true,
  data: { id, record },
  meta: {
    command: "AtualizarTrabalho",
    operation_committed: true,
    operation_status: "success",
    correlation_id,
    event_id,
    audit_status: "recorded" | "pending_retry" | "failed",
    audit_retryable: true,
    warnings: []
  }
}
```

`success` deve significar que a operação de negócio foi concluída; `operation_committed` remove qualquer dúvida e `audit_status` tem ciclo independente.

O `unwrapCommandResult` atual devolve apenas `data` e relança erro. Antes de usá-lo, o adapter deverá inspecionar/preservar `meta`, warnings e auditoria; caso contrário, `pending_retry` voltará a ficar silencioso. Uma evolução do helper pode devolver `{ data, meta }`, mas não deve combinar a migração com refatoração ampla de consumidores.

O audit service deve lançar erro tipado; nunca retornar `null`. Serialização e redaction ficam dentro do tratamento. Fire-and-forget só é aceitável com fila durável, não com promise ignorada, memória ou `localStorage`.

## 10. Imutabilidade e prevenção de loops

### 10.1 Eventos imutáveis

Devem ser append-only:

- criação, atualização e exclusão confirmadas;
- tentativas bloqueadas ou com falha;
- intenção e resultado de exclusão física;
- confirmação/aprovação de ação sensível;
- início, conclusão, erro e retry de processamento por agente;
- eventos de compensação ou restauração.

Correções não editam o evento antigo: anexam um novo evento que referencia o anterior. Estatísticas, status corrente e índices de busca podem ser projeções reconstruíveis e mutáveis.

### 10.2 Guardas contra recursão e ação infinita

1. `EventoSistema` e o próprio event store ficam fora da instrumentação de entidades de negócio.
2. A flag interna equivalente a `skipAudit` só pode ser definida no backend; UI, automação e LLM não podem enviá-la.
3. Agentes assinam uma allowlist de eventos de negócio, normalmente `categoria_evento = mutacao`; não processam receipts de processamento, eventos técnicos/segurança ou eventos emitidos por eles mesmos, salvo regra nominal.
4. Cada job usa idempotência por `(evento_pai_id, agente_id, agente_versao)`; receipts usam chave distinta com run, tentativa e transição.
5. Alteração gerada por agente preserva `correlation_id`, registra `causation_id` e origem `agente`.
6. Impor limite de profundidade causal e número de mutações por correlação; excedente vira evento bloqueado e alerta.
7. Não executar update nem emitir novo evento de mutação quando o diff normalizado for vazio.
8. O agent processing anexa recibos; não atualiza o evento original.
9. Bloquear repetição da assinatura `comando + entidade + registro_id` dentro da mesma cadeia, salvo exceção nominal justificada.
10. O registry não expõe commands de auditoria, `EventoSistema` ou `RegistroIA` para Central IA/agentes.

## 11. RLS, permissões e dados sensíveis

### 11.1 Impacto do estado atual

| Grupo | Situação relevante |
|---|---|
| `RegistroIA` | Create/read sem condição declarada; update/delete por admin. Inadequado para log universal e imutável. |
| `Trabalho` e `AppConfig` | Não declaram RLS. `AppConfig` contém `openai_key` e deve ser explicitamente excluída de snapshots genéricos. |
| `Cliente`, `Contrato`, `CicloMensal`, `Tarefa`, `PecaConteudo` | Create/read sem condição declarada; update/delete dependem de responsável, criador ou admin conforme a entidade. |
| `Catalogo` | Escritas restritas a admin; read sem condição declarada. |
| `Financeiro` | Create admin; read/update/delete por criador ou admin. |
| `ConversaIA` e `MensagemIA` | Create sem condição declarada; demais operações ligadas a `created_by`. |

O cliente Base44 usa `requiresAuth: false`. Rota React, prompt e command frontend não constituem fronteira de autorização. O futuro executor backend deve derivar `auth.me()`, validar permissão para o comando e só então usar service role, quando necessário.

### 11.2 Política futura para `EventoSistema`

- **Create:** somente event store/backend confiável. UI, Central IA e agentes não criam eventos diretamente.
- **Read:** admin/auditor; se ainda não existir papel de auditor, começar restrito a admin. Outras pessoas recebem projeção sanitizada e limitada, se houver necessidade.
- **Update/Delete:** negar na operação comum, inclusive para admin. Correção e compensação geram novo evento. Retenção/redaction legal de payload exige processo de manutenção excepcional, tombstone e trilha externa; anexar correção não remove PII do evento antigo.
- **Service role:** não é autorização. Toda função deve reautorizar o ator original e registrar uso do privilégio.
- **Tela:** filtros e paginação server-side, busca por correlação/registro/comando, detalhe mascarado e sem carregar 500 snapshots para o cliente de uma vez.

A sintaxe exata para negar update/delete e restringir o criador deve ser validada na Base44 antes de criar o schema; este plano não inventa uma regra não comprovada.

### 11.3 Classificação e redaction

Políticas devem ser por entidade e versionadas:

1. **Proibido registrar:** chaves, tokens, cookies, headers de autorização, senhas, segredos, `AppConfig.openai_key` e objetos de erro brutos.
2. **Restrito:** CPF/CNPJ, endereço, e-mail, WhatsApp, faturamento, valores contratuais/financeiros, boleto/comprovante, links internos, prompts, comentários e textos livres. Armazenar valor completo somente após confirmar criptografia, necessidade, acesso e ciclo de vida; caso contrário, mascarar ou usar HMAC protegido quando houver necessidade de comparação.
3. **Operacional comum:** IDs, status, datas, flags e nomes não sensíveis podem compor o snapshot sanitizado.

Para `MensagemIA`, a universalidade deve registrar a criação/alteração/exclusão, mas não duplicar o conteúdo integral: usar conversa, role, ordem, tamanho e HMAC do conteúdo quando realmente necessário. `MAPEAMENTO_MUTACOES.md` dispensava um evento por mensagem comum; este plano altera deliberadamente essa política porque o objetivo atual exige cobrir todas as criações, updates e deletes. A minimização de payload evita transformar auditoria em cópia do chat. Para `AppConfig`, registrar apenas que determinado campo mudou, nunca seu valor.

O sanitizer deve usar allowlist, remover campos desconhecidos, ordenar chaves para JSON canônico e produzir `campos_alterados`. Nunca usar hash simples de PII ou segredo. A UI aplica mascaramento adicional.

Para conciliar imutabilidade e descarte, o núcleo do evento deve conter metadados mínimos e imutáveis. Se um snapshot restrito integral for indispensável, armazená-lo criptografado sob ciclo de vida próprio e referenciá-lo por `payload_ref`; o evento mantém HMAC/tombstone quando o payload expira. Se a Base44 não suportar essa separação com segurança, não persistir o valor restrito bruto. Retenção e descarte devem ser definidos antes de produção; auditoria não significa retenção ilimitada de PII.

## 12. Estratégia para exclusões físicas atuais

Os oito services de negócio possuem `delete(id)` físico: Cliente, Contrato, Catalogo, CicloMensal, Financeiro, Trabalho, Tarefa e PecaConteudo. Eles concentram os 14 cenários conceituais já mapeados:

- oito exclusões manuais das entidades acima;
- duas remoções de parcelas financeiras excedentes;
- overwrite de tarefas;
- overwrite de peças;
- remoção de item legado do catálogo;
- exclusão solicitada pela Central IA, que pode alcançar os oito branches de command.

`ConversaIA` já usa exclusão lógica por `status = "excluida"`.

Política gradual recomendada:

1. Não adicionar novas exclusões físicas genéricas.
2. Preferir arquivamento/exclusão lógica quando a entidade já possui estado adequado; novos campos exigem análise de schema e autorização próprias.
3. Reservar purge físico para command nominal, como `ExcluirTrabalhoDefinitivamente`, nunca `delete` arbitrário exposto a IA.
4. Consultar todos os dependentes com filtro/paginação; não usar listas limitadas a 500.
5. Persistir intenção e snapshot sanitizado antes de todo purge físico; checagens adicionais variam conforme o risco.
6. Exigir confirmação verificável e registrar dependências, consequência e modo de exclusão.
7. Em overwrite, calcular diff e validar o novo conjunto antes de remover somente itens obsoletos.
8. Registrar cada item excluído com a mesma correlação e resultado agregado `parcial` se alguma etapa falhar.
9. Não reconstruir eventos fictícios para exclusões passadas. Sem snapshot/log autorizado, o estado anterior é desconhecido.

## 13. Estrutura proposta para services e commands

Esta é uma estrutura lógica futura; nenhum arquivo abaixo foi criado:

```text
src/
├── commands/
│   ├── core/
│   │   └── command-client.js
│   └── ... commands nominais existentes
├── services/
│   ├── auditoria/
│   │   └── event-query-client.js
│   ├── core/
│   │   ├── command-result.js
│   │   └── service-error.js
│   └── ... services atuais, apenas durante a transição
└── ...

base44/functions/executeNextOSCommand/
├── entry.ts
└── lib/
    ├── command-registry.ts
    ├── command-context.ts
    ├── command-executor.ts
    ├── event-store.ts
    ├── outbox.ts
    ├── snapshot-policies.ts
    ├── repositories/...
    └── handlers/...
```

Responsabilidades:

- `command-client` frontend: transporte e adapter de UI; não autoriza, não captura snapshot e não grava evento.
- `event-query-client` frontend: consulta projeção permitida; não expõe append.
- `command-context` backend: contrato imutável derivado/validado com ator, origens, correlação, causalidade, idempotência e confirmação.
- `command-executor` backend: sequência validar → autorizar → snapshot → mutação → evento → resultado.
- repositories/services backend: leitura pontual e persistência; não conhecem React, toast ou TanStack Query.
- `snapshot-policies` backend: allowlist/redaction por entidade e versão.
- `event-store` backend: append interno em `EventoSistema`; nunca é command público.
- outbox/reconciliador: retry somente do evento e alerta de lacunas.
- `command-registry`: allowlist nominal e schema por comando; não aceitar `{ entity, operation, data }` como API pública.
- adapters de UI: chamam command e invalidam cache a partir do retorno.

As funções Deno atuais são autocontidas e não podem simplesmente importar os aliases Vite `@/`. A implementação deverá validar o mecanismo de compartilhamento suportado pela Base44 ou manter módulos internos à função, sem copiar regras divergentes. Também deve verificar a diferença de SDK: as funções atuais fixam `@base44/sdk@0.8.25`, enquanto o frontend declara `^0.8.38`, especialmente para `get`, RLS, service role e eventual suporte transacional.

### 13.1 Evolução dos commands atuais

Em vez de:

```js
atualizarTrabalho(id, payload)
```

o contrato lógico passa a ser:

```js
executarAtualizarTrabalho({ id, payload, context })
```

No backend, todo o contexto recebido é não confiável. O executor recalcula o ator pela autenticação, gera a correlação raiz quando ausente, valida a continuidade de correlação/causalidade existente e reconstitui origem, executor e confirmação a partir de evidência confiável. UI/LLM não podem declarar origem `agente`, `automacao` ou `funcao_backend`, escolher `skipAudit` nem forjar confirmação/idempotência.

`RegistrarEventoSistema` não deve existir no registry público. Central IA, automações e agentes só podem solicitar commands de negócio permitidos; o executor gera o evento internamente.

## 14. Migração gradual por módulos

| Fase | Escopo futuro | Critério de saída |
|---:|---|---|
| 0 | Aprovar contrato de evento, RLS, retenção, redaction, garantia/outbox e capacidades Base44 | Decisões registradas e testes planejados, sem ambiguidade sobre atomicidade |
| 1 | Criar núcleo backend, context, event store, outbox/reconciliação e `CommandResult.meta` | Falhas de auditoria injetadas não geram retry da mutação nem lacuna silenciosa |
| 2 | **Piloto Trabalho / Portfólio**, primeiro pela UI | Create/update/delete com before/after, ator, origem, correlação e purge protegido; branch genérico de Trabalho na Central IA bloqueado temporariamente para não contornar o piloto |
| 3 | Substituir o branch genérico atual de Trabalho na Central IA pelo command backend auditável | Origem `central_ia`, raiz/solicitante e confirmação preservados; sem CRUD genérico |
| 4 | Catálogo: CRUD/visibilidade; seed por último | Exclusões legadas e referências verificadas; uma correlação por sincronização |
| 5 | Clientes: tela, quiz público, status derivado e pasta Drive | PII redigida, ator anônimo do quiz, service role reautorizada e efeito externo correlacionado |
| 6 | Contratos + Financeiro | Um algoritmo canônico de cobranças; falha parcial e exclusões financeiras protegidas |
| 7a | CicloMensal e evento-raiz do fluxo | Orquestração e resultado parcial correlacionados |
| 7b | Tarefa | CRUD, geração e overwrite migrados sem ampliar o escopo para peças |
| 7c | PecaConteudo | CRUD, geração, publicação e roteiros; campos/enums divergentes resolvidos em tarefa própria |
| 8 | ConversaIA + MensagemIA e demais escritas especiais | Commands próprios, conteúdo não duplicado e fim de catches silenciosos |
| 9 | Central IA completa, agentes e automações | Somente registry de commands migrados; idempotência, causalidade e limite de profundidade |
| 10 | Tela universal e legado `RegistroIA` | Paginação/RLS/máscara; `RegistroIA` claramente legado ou importado com qualidade parcial explícita |

Não fazer dual-write indefinido em `RegistroIA` e `EventoSistema`. Durante a transição, `EventoSistema` é canônica somente para commands explicitamente habilitados; um indicador de cobertura por módulo deve impedir a falsa alegação de auditoria total.

## 15. Primeiro piloto: Trabalho / Portfólio

### 15.1 Por que é o melhor piloto

- três operações em um único service/arquivo de commands;
- uma tela de gestão concentrada;
- já passa por `trabalhoService` e commands;
- não participa de cascatas ciclo/financeiro;
- tem menos PII que Cliente e menos criticidade que Financeiro;
- permite validar efeito público (`visivel_no_site`) e exclusão física;
- também é alcançado pela Central IA, permitindo testar duas origens após estabilizar a UI.

### 15.2 Pré-condições

- `EventoSistema`, sua RLS e o backend writer aprovados em tarefa separada;
- autorização/RLS de `Trabalho` definida;
- command context e idempotência disponíveis;
- política de snapshot para textos, URLs e `cliente_id` aprovada;
- exclusão física com intenção prévia e confirmação verificável;
- preservar o `load()` manual de `OSTrabalhos.jsx`; não combinar o piloto com migração para TanStack Query;
- ambiente de teste sem gravação em produção.

### 15.3 Critérios de saída

- eventos corretos para create, update, delete, falha e no-op;
- snapshots vêm de leitura autoritativa, não do formulário;
- `correlation_id` aparece no resultado e pode ser verificado por teste/consulta administrativa; a tela universal completa fica para a fase 10;
- na extensão da fase 3, usuário e Central IA são diferenciados sem perder origem raiz nem solicitante;
- falha após commit não faz a UI repetir a mutação;
- falha antes de delete físico impede o delete explicitamente;
- evento não pode ser atualizado/apagado pelo fluxo comum;
- testes de redaction, concorrência, idempotência e loop passam;
- build e lint passam.

## 16. Riscos e decisões que precisam de confirmação antes de implementar

1. A Base44 oferece transação, trigger confiável ou mecanismo de outbox para mutation + evento?
2. Qual é a sintaxe suportada para negar completamente update/delete e restringir create ao backend?
3. Quais limites de tamanho, indexação e paginação existem para o evento?
4. Quais papéis podem ler auditoria e quais campos cada papel vê?
5. Quais campos restritos precisam de valor histórico completo e quais aceitam máscara/hash?
6. Qual retenção vale por classe de dado e ambiente?
7. Haverá projeção de processamento por agente ou apenas receipts append-only?
8. Qual política de compensação vale para fluxos compostos sem transação?

Sem resposta para os itens 1 e 2, a implementação pode ser um bom log operacional, mas não deve ser chamada de auditoria universal forte.

## 17. Rastreabilidade dos requisitos desta análise

| Requisito | Resposta no plano |
|---:|---|
| 1. Schema atual de `RegistroIA` | Seção 3.1 |
| 2. Campos que atendem | Seção 3.1 |
| 3. Campos ausentes | Seção 6 |
| 4. Ampliar ou criar `EventoSistema` | Seções 1 e 5 |
| 5. Entidade, ID, ação, snapshots, usuário, origem, comando, correlação, data e agente | Seções 6 e 7 |
| 6. Captura anterior em update/delete | Seção 8 |
| 7. Falha de auditoria | Seção 9 |
| 8. Eventos imutáveis | Seção 10.1 |
| 9. Prevenção de loops | Seção 10.2 |
| 10. Origens | Seção 7 |
| 11. Migração gradual | Seção 14 |
| 12. Primeiro piloto | Seção 15 |
| 13. RLS, permissões e sensibilidade | Seção 11 |
| 14. Exclusões físicas | Seção 12 |
| 15. Serviços e comandos | Seções 4 e 13 |

## 18. Validação desta entrega

- `npm run build` e `npm run lint` foram tentados, mas `npm` não está disponível no `PATH` deste ambiente.
- O ESLint equivalente foi executado diretamente com o Node fornecido pelo ambiente e concluiu com sucesso, sem erros.
- O build equivalente do Vite iniciou, mas o sandbox bloqueou o subprocesso do esbuild com `spawn EPERM`. A tentativa autorizada fora do sandbox não foi liberada pelo ambiente; portanto, o build ficou inconclusivo.
- Nenhuma dependência foi instalada ou atualizada.
- A verificação de escopo confirmou somente o novo Markdown no worktree.

## 19. Limites desta entrega

- Apenas `docs/PLANO_EVENTOS_AUDITORIA.md` foi criado.
- Nenhum código-fonte, schema Base44, permissão, serviço, command ou dependência foi alterado.
- `EventoSistema` não foi criada.
- Nenhum módulo foi instrumentado.
- Nenhuma leitura ou gravação de dado real foi executada.
