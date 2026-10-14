# Next OS — matriz minima de regressao

Selecione os fluxos diretamente alterados **e os consumidores dependentes**. Para alteracoes de cache, performance, requests, services ou commands compartilhados, executar o conjunto transversal, nao apenas a tela editada. Registrar resultado observado; nao presumir que um teste automatizado substitui a validacao autenticada.

| Fluxo | Cenario obrigatorio | Evidencia de aceite |
| --- | --- | --- |
| Tarefas/responsaveis | Editar somente o responsavel, navegar, voltar e recarregar; simular uma resposta de rede atrasada | Responsavel persiste; status, datas e outros campos permanecem inalterados; versao antiga nao retorna |
| Status/conclusao | Alterar status, concluir e reabrir; clicar duas vezes e repetir sob falha de rede | Persistencia confirmada; nenhuma duplicacao ou retrocesso; automacoes executadas conforme a regra |
| Agenda/gravacao | Salvar/reagendar uma captacao e concluir apenas o agendamento | Data, hora e responsavel persistem; gravacao nao passa a realizada sem confirmacao propria; sincronizacao permanece |
| Pauta/briefing e Roteiros IA | Concluir pauta, abrir por Tarefas, gerar roteiros do ciclo, navegar e voltar | Contexto e vinculos preservados; quantidade correta; nomes, aprovados e versoes nao mudam indevidamente |
| Entregaveis e Drive | Concluir gravacao, verificar geracao e vinculo dos entregaveis; reenviar mesma intencao | Entregaveis esperados gerados uma vez, sem duplicacao; arquivos/roteiros ficam nas pastas corretas e acessiveis |
| Upload/video | Upload na primeira tentativa, erro controlado, retentativa, sair da aba e retornar | Arquivo nao se perde por erro parcial; estado distingue envio/confirmacao; miniatura e acesso no portal funcionam |
| Portal do cliente | PIN, aprovacao de roteiro/video, compartilhamento e copia de link; sair e retornar | Acesso no tenant correto; acao persiste; sem tela branca; link e estado permanecem corretos |
| Financeiro/contratos | Reabrir registro de cliente nao envolvido e validar parcelas, vencimentos e aceite quando servicos compartilhados mudam | Nenhuma mudanca inesperada de valor, contrato, permissao ou estado |
| Sessao/cache/tenant | Alternar empresa, usuario/perfil e atualizar pagina; simular 401/403/timeout | Sem vazamento, sem dados de outro tenant; acesso negado nao vira ausencia de dados; erro explicito quando necessario |
| Rede/UX responsiva | iPhone/PWA e desktop; clique rapido, troca de aplicativo, conexao instavel e retorno | Feedback imediato sem sucesso falso; transacao nao se perde silenciosamente; retry nao duplica |

## Regra especifica para otimizacoes de desempenho

1. Medir o que esta lento (interface, request, write, automacao ou Drive). Se houver medicao comparavel, registrar antes/depois, com p50/p95 quando possivel.
2. Preservar o conjunto completo de efeitos e os contratos de erro. Remover request so apos confirmar quem executa o efeito e que ele continuara a ocorrer.
3. Separar UI otimista de confirmacao real no backend; reconciliar cache e invalidar consultas relacionadas sem sobrescrever dados posteriores.
4. Verificar concorrencia, retries, navegacao e retorno do segundo plano. Nao reduzir latencia declarando operacoes concluidas antes da confirmacao.
5. Em qualquer falha de aceitacao ou nova regressao, a otimizacao nao esta pronta para publicacao.

## Como relatar limites da validacao

- **Aprovado:** teste executado, resultado registrado e criterio cumprido.
- **Falha preexistente:** comparada contra baseline anterior e descrita; nao tratar como sucesso.
- **Bloqueado:** teste nao executado por ambiente, dependencia ou falta de autenticacao; nao dizer que passou.
- **Falha nova:** NO-GO ate corrigir ou reverter. Nao mascarar alterando ou desabilitando testes.
