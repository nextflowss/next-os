# Next OS — auditoria de consistência

Data: 13/10/2026. Aplicativo: `69caf8088ce80d700995055d`.

## Escopo e resultado

Auditoria das alterações recentes de carregamento, leituras agrupadas, cache compartilhado, gravação de tarefas, responsáveis, agenda e recálculo operacional. Incluiu revisão dos ajustes do Base44 e das alterações anteriores feitas nesta conversa. Não foi executada uma reversão geral nem uma migração de dados.

Referência anterior às correções: commit `08c926380d82edf448076baabc34c963b78a2db3`. Ponto de recuperação anterior: `6ace97450f7fa1afa6e22f85`, “Antes da auditoria de consistencia de carregamentos e gravacoes”. Código validado antes deste relatório: `36315b626838750ca55c8d153b29aa8f673da712`.

## Problemas confirmados e ajustes

1. **Resposta inválida confundida com lista vazia.** A camada de dados devolvia listas vazias quando a resposta não continha o recurso solicitado. Agora valida o formato e apresenta erro, sem concluir que o histórico desapareceu. Uma lista vazia realmente confirmada continua válida.

2. **Dados carregados apagados após uma falha parcial.** A tela de tarefas substituía dados auxiliares por listas vazias. Agora mantém os últimos dados confirmados em falhas temporárias, mostra aviso e limpa o escopo quando o acesso é negado. Respostas antigas não substituem registros mais novos nem alterações em andamento.

3. **Telas usando versões diferentes do registro.** Escritas diretas pelo serviço não atualizavam necessariamente o cache usado pelas demais telas. A camada autorizada agora reconcilia o registro confirmado, cancela leituras anteriores e invalida os dados relacionados. Após recálculo operacional, as consultas de produção são revalidadas. O cache operacional é limpo ao mudar usuário, empresa ou permissões, sem apagar dados do banco.

4. **Troca de responsável reenviando status antigo.** O formulário comparava valores normalizados com campos legados nulos e podia reenviar o formulário inteiro. Agora compara a versão inicial normalizada e envia apenas os campos editados. O comando de tarefa não inclui status, conclusão ou datas históricas numa simples alteração de responsável. Substituir o responsável principal também não mantém o anterior indevidamente na lista.

5. **Automações repetidas e retorno de falha tratado como sucesso.** A conclusão automática passa a verificar o resultado do comando, impede disputa com uma edição em andamento e limita tentativas da mesma versão da tarefa. O formulário não é reaberto por um link da URL a cada atualização da página.

6. **Agenda restaurando uma versão antiga da tarefa.** O retorno do salvamento da agenda reenviava o retrato da tarefa existente quando o modal foi aberto. Agora não substitui tarefas existentes; somente acrescenta a tarefa realmente criada no fluxo avulso. A edição de um agendamento envia apenas campos editados.

7. **Chamadas secundárias duplicadas.** O modal chamava novamente a sincronização Google que o backend já executa e concorria com a página na conclusão da tarefa de agendamento. Essas duplicações foram retiradas. A sincronização do Google permanece no backend; não foi removida a integração.

8. **Tentativa repetida criando outra tarefa.** O fluxo avulso conserva a tarefa criada caso apenas a agenda falhe e reutiliza a chave da mesma intenção ao tentar novamente. Sucesso depende de um registro confirmado pelo servidor. Isso reduz duplicações sem afirmar garantia transacional para todos os cenários de concorrência.

9. **Agendamento confundido com realização.** A sincronização de produção marcava como realizado um compromisso passado ou do dia ao concluir uma tarefa de agendamento. A nova regra distingue preparar a agenda de executar a gravação. Também sincroniza o responsável da tarefa com o compromisso vinculado, preservando eventos arquivados e cancelados conforme a regra aplicável.

10. **Diagnóstico perdido ao encapsular erros.** A camada de serviço passa a preservar código, status e limite de retentativas. Falhas de cache ou de atualização secundária não devem ser apresentadas como perda de uma gravação principal já confirmada.

## Correção comprovada em dados reais

Cliente: Top Fit Academia / Dagilla Lopes. Ciclo: outubro de 2026, `6aba9adc6c8e6106d37e2dad`.

Compromisso `6ace90cc21fcb8863ffe2644`, em 13/10/2026 às 14:00, ligado à tarefa “Agendar gravação” (`6aba9bae28b6f9fef16ed565`). A tarefa de gravação efetiva (`6aba9bb1969f5fc87fde0e6d`) permanecia em andamento.

Os eventos de auditoria `6ace90fa087e96ed806c9e43` e `6ace910b49e7bfc66bc20597` registram a passagem automática de agendado para realizado por `agenda_status_synchronized_from_task`, motivo `task_concluida`. Isso comprova que não houve, nesses eventos, confirmação de realização pelo operador.

Foi restaurado somente `status: agendado`, pelo gateway operacional autorizado do Next OS, com chave `audit-20261013-agenda-6ace90cc-correct-scheduling`. A resposta confirmou auditoria registrada e sincronização bem-sucedida com o Google Agenda. Gravação confirmada às 20:55:42 UTC (17:55:42 de Brasília). Uma nova leitura confirmou o estado agendado; data, horário e responsável foram preservados.

Nenhuma outra alteração de registro de negócio foi executada nesta auditoria. Não foram apagados clientes, tarefas, roteiros, arquivos, contratos ou lançamentos financeiros. Não foram alterados schemas, RLS, permissões, dependências ou segredos. Não foram criados entregáveis antecipadamente: o fluxo atual de geração após a gravação foi preservado.

## Validação

| Verificação | Antes | Depois |
| --- | --- | --- |
| Testes de interface e serviços | 542 aprovados / 6 falhando / 548 total | 577 aprovados / 6 falhando / 583 total |
| Novos testes de regressão | — | 35 aprovados |
| Lint | — | Aprovado |
| Build | — | Aprovado |
| Verificação de diferenças | — | Aprovada |

Os novos testes cobrem leitura atrasada, falha parcial, isolamento do cache, envio de campos editados, troca de responsável, proteção da conclusão, clique duplo, confirmação real, recuperação da agenda e a função de regra compartilhada usada pelo backend.

As mesmas seis falhas anteriores continuam: duas em `OSTrabalhos.test.jsx` (botão de colaboração), duas em `aiResponse.test.js` (expectativas do payload), uma em `pdfAdapters.test.js` (numeração esperada no HTML) e uma em `peca-task.service.test.js` (reconciliação de formato). Não foram ocultadas nem foram enfraquecidas suas verificações. Esses pontos exigem análise específica; testes aprovados não equivalem a garantia de todo o aplicativo.

A verificação geral de tipos continua com erros anteriores em arquivos não modificados nesta auditoria. A suíte integral de funções Deno não pôde executar porque `@base44/sdk@0.8.25` não está no cache do ambiente. Não foi instalada dependência para contornar isso. A regra pura nova do backend foi testada pelo Vitest, mas isso não substitui um teste completo da função implantada.

O conector OAuth do Next OS respondeu com sucesso a consultas e à correção operacional. Não houve teste visual autenticado completo no iPhone, medição de latência antes/depois nem acesso aos logs de produção pela CLI não autenticada.

## Arquivos modificados e adicionados

- `base44/functions/syncProductionState/handler.ts`
- `base44/shared/agenda-task-state.ts`
- `src/commands/producao/tarefa.commands.js`
- `src/commands/producao/tarefa.consistency.test.js`
- `src/features/os/tarefas/TaskAgenda.jsx`
- `src/features/os/tarefas/TaskAgenda.consistency.test.jsx`
- `src/features/os/tarefas/task-state-consistency.js`
- `src/features/os/tarefas/task-state-consistency.test.js`
- `src/pages/os/OSTarefas.jsx`
- `src/security/access-session.js`
- `src/services/access/access.service.js`
- `src/services/access/access.consistency.test.js`
- `src/services/access/operational-cache.js`
- `src/services/access/operational-cache.test.js`
- `src/services/core/service-error.js`
- `src/services/producao/production-state.service.js`
- Este relatório: `docs/auditoria-consistencia-2026-10-13.md`

## Publicação e conferência final

Na verificação de encerramento, o build local era `index-BlmYV91p.js`, enquanto o site público servia `index-Di9s5Br9.js`. Portanto, a interface pública ainda não utilizava este conjunto de correções. As alterações de código precisam ser publicadas pelo Base44. A correção pontual do compromisso da Dagilla já foi aplicada e relida no banco real.

Após publicar, conferir o percurso: alterar um responsável, mudar de tela, voltar e atualizar; repetir com status; salvar uma agenda e confirmar que data e responsável persistem, sem marcar a gravação como realizada ao apenas agendá-la. Verificar ainda um erro de rede e uma tentativa repetida, mantendo o formulário e sem produzir nova tarefa indevida. Não há afirmação de solução universal nem de desempenho instantâneo em condições de rede desconhecidas.
