# Fase 2 — comparação nativa de progresso do ciclo

Candidata de **leitura**, não regrava ciclo, status, tarefas, peças, agenda,
financeiro ou provider. A operação nativa same-origin preview_cycle_progress
usa o algoritmo manual original de syncProductionState, extraído sem alterar
suas regras. Em particular, tarefa cancelada fica fora do denominador; a rotina
diária usa outro critério. O cálculo não reinterpreta o resultado de uma como
a outra. O retorno distingue registro salvo e candidato automático, incluindo
override e contagem de bloqueios. Não retorna peças, tarefas, agenda ou PII.

- Uma consulta SQL reúne o ciclo e o grafo completo no mesmo snapshot, presos
  à empresa e à referência. O limite original (500 em cada recurso) e vínculos
  ambíguos erram de forma explícita, nunca completam um grafo truncado.
- Sessão, empresa read_ready, módulos e, para Produção, responsabilidade
  do ciclo. Exige permissão de atualizar Tarefa e CicloMensal, mais auditoria.
  Sem caminho alternativo para recalculate_cycle ou resume_automatic_status.
- Schema incremental depois de native-operational-schema; nenhum gate
  inserido por DDL, autorização SQL ou feature pública. Se aprovado em
  homologação, papel operacional ganha somente SELECT no gate. A ativação
  nominal pelo dono da tabela é separada e revogável. A interface nativa\n  só mostra a ação com VITE_NEXTOS_CYCLE_PROGRESS_PREVIEW=true; nenhum deploy.
- Gate off/ausente bloqueia o recorte sem tocar o restante. Não mudar coluna
  read_ready nem abrir tabelas ou funções fora do papel existente.

**Etapa de escrita ainda bloqueada:** applyCycle antigo também executa
ensureCycleInternalCostExpense se concluído, inclusive em replay idempotente.
Uma implementação só de status perderia o lançamento ou alteraria financeiro
sem evidência. Antes dessa etapa: reconciliação do custo/vínculo canônico,
mesma transação para grafo/revisão e recibo; conflito entre cálculo agendado e
manual; integração do efeito financeiro nominal com a política existente;
preservar override, cancelamento e revalidação da intenção humana. Não liberar
providers nem usar recálculo para aprovar ou publicar entregável.

## Próximo recorte: tema/legenda em entregável de ciclo

Em peca.commands.js, atualizarPecaAuditoria chama recalculate_piece após
salvar alterações de ciclo, mesmo de texto. Apenas projeto sem ciclo pula
automaticamente. Em syncProductionState, a edição pode alterar o cálculo da
peça (mudança de evidências do arquivo/tarefas), o status e progresso do ciclo e
lançar seu custo interno. O fato de a coluna de texto não entrar no hash não
prova que já não exista recálculo pendente.

Uma edição de metadados que não pode atualizar status nem financeiro só é
compatível se, no mesmo snapshot transacional da edição, o ciclo for
inequivocamente não terminal, não houver projeto vinculado, e o algoritmo e as
precondições idempotentes originais confirmarem que **ambos** os recálculos
seriam no-op. Validar responsabilidade pela peça/ciclo, vínculo coerente com
cliente/contrato, grafo completo, revisões e override. Uma leitura prévia não
substitui a revalidação transacional; não confiar em números enviados pela UI.
Se algum estado derivado divergir, deixar tudo intacto e sinalizar que a
sincronização precisa estar pronta. Não usar fallback Base44 nem resposta de
sucesso parcial. Este recorte ainda não implementa a escrita.

A via completa exige transação serializável com retries limitados ou
bloqueio transacional de grafo compartilhado com todos os escritores,
checagem de alterações concorrentes da rotina diária, efeitos de peça e ciclo
sob o mesmo recibo, e autorização específica para reconciliar custos internos.
Só então tratar conclusão de ciclo: validar contrato, custo e chave
custo-interno:ciclo:ID; reutilizar exatamente o movimento existente somente
se tipo, origem, vínculo, valor e classificação conferirem; registrar uma vez,
com a política já existente, sem pagamento externo. Em falha de autorização,
auditoria, vínculo, stale/replay divergente ou ambiguidade, não gravar.

Casos obrigatórios: alteração só de texto em snapshot idempotente e não
terminal, override preservado; recálculo necessário por tarefa, agenda ou
arquivo recente, sem mudança parcial; ciclo concluído (mesmo com hash igual)
jamais ganha custo num comando de texto; app sem evento humano não aprova nem
publica; retry idêntico, revisão antiga e concorrência com ação de Produção e
com manutenção; tenant diferente, cliente misturado, conjunto incompleto e
atuante não responsável; recarga confirma apenas alterações autorizadas.
