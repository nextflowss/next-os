# Checklist de deploy — Next OS

Este checklist é pré-condição operacional. A presente revisão não executou deploy nem acessou dados reais.

## Pré-deploy

- [ ] Publicar os schemas Base44 aprovados na versão candidata.
- [ ] Validar as RLS em homologação, com usuário anônimo, usuário autenticado, perfis operacionais e administrador.
- [ ] Confirmar que `OPENAI_API_KEY` existe somente como Secret protegido das Base44 Functions.
- [ ] Configurar nas Base44 Functions:
  - [ ] `OPENAI_API_KEY`
  - [ ] `OPENAI_ROTEIRO_MODEL`, se for necessário sobrescrever o modelo padrão.
  - [ ] `OPENAI_TRANSCRIPTION_MODEL`, se for necessário sobrescrever o modelo padrão.
- [ ] Publicar `nextosAI` e `transcribeAudio` e confirmar que ambas estão acessíveis pelo SDK Base44 autenticado.
- [ ] Confirmar limites de payload, timeout, allowlist de operações e mensagens de erro sanitizadas.
- [ ] Revisar logs para garantir ausência de tokens, prompts sensíveis e stack traces.

## Homologação funcional

- [ ] Testar login, sessão expirada, logout e acesso negado a rota protegida.
- [ ] Executar as sete funcionalidades de IA: Central IA, Propostas IA, Resumo do dia, Roteiros, Organização de briefing, Revisão de tarefa e Geração de conteúdo de peça.
- [ ] Confirmar que os modelos efetivos vêm de `OPENAI_ROTEIRO_MODEL` e `OPENAI_TRANSCRIPTION_MODEL` nas Functions, mantendo os padrões definidos no backend.
- [ ] Testar limite de payload, operação não autorizada, sessão ausente/expirada e timeout da OpenAI.
- [ ] Testar MCP com Base44 real, token de menor privilégio, paginação, filtro de arquivamento, sanitização e falha fechada.
- [ ] Testar agente com Base44 real, somente leitura, determinismo, entidades arquivadas e ausência de execução de commands.
- [ ] Confirmar criação/atualização/arquivamento e registro de `EventoSistema` nos fluxos autorizados.
- [ ] Confirmar que `EventoSistema` é append-only na prática, inclusive sem update/delete disponíveis ao perfil de aplicação.

## Rollback e credenciais

- [ ] Registrar as versões anteriores do frontend e das Base44 Functions e manter o rollback preparado.
- [ ] Definir critério de rollback: falha de autenticação, RLS, Functions, MCP/agente ou corrupção de auditoria.
- [ ] Testar retorno para a versão anterior sem alterar schemas de forma irreversível.
- [ ] Rotacionar tokens de integração antes da janela de produção, quando aplicável.
- [ ] Revogar tokens antigos após confirmar a versão estável.
- [ ] Registrar responsáveis, horário, evidências e autorização para cada etapa.

## Gate de decisão

- Estes itens são gates obrigatórios de homologação: schemas Base44 publicados; RLS validada com usuários reais de teste; Secrets e Functions Base44 configurados/publicados; sete funcionalidades de IA testadas; MCP e agente testados contra Base44 real; `EventoSistema` real verificado; tokens rotacionados e revogados conforme plano; rollback testado.
- [ ] Todas as validações pendentes acima foram executadas em homologação.
- [ ] As pendências de auditoria, RLS, persistência de IA e fonte Base44 real foram resolvidas ou formalmente aceitas pelo responsável técnico.
- [ ] Só então marcar a release como aprovada para produção.
