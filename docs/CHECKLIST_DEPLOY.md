# Checklist de deploy — Next OS

Este checklist é pré-condição operacional. A presente revisão não executou deploy nem acessou dados reais.

## Pré-deploy

- [ ] Publicar os schemas Base44 aprovados na versão candidata.
- [ ] Validar as RLS em homologação, com usuário anônimo, usuário autenticado, perfis operacionais e administrador.
- [ ] Confirmar que `OPENAI_API_KEY` existe somente como variável protegida da Vercel.
- [ ] Configurar na Vercel:
  - [ ] `OPENAI_API_KEY`
  - [ ] `NEXTOS_ALLOWED_ORIGINS`
  - [ ] `NEXTOS_BASE44_APP_ID`
  - [ ] `NEXTOS_OPENAI_MODEL`
- [ ] Confirmar que frontend e API serão publicados no mesmo projeto Vercel e que `/api/nextos-ai` está acessível pelo frontend.
- [ ] Confirmar limites de payload, timeout, CORS e mensagens de erro sanitizadas.
- [ ] Revisar logs para garantir ausência de tokens, prompts sensíveis e stack traces.

## Homologação funcional

- [ ] Testar login, sessão expirada, logout e acesso negado a rota protegida.
- [ ] Executar as sete funcionalidades de IA: Central IA, Propostas IA, Resumo do dia, Roteiros, Organização de briefing, Revisão de tarefa e Geração de conteúdo de peça.
- [ ] Confirmar que o modelo efetivo vem de `NEXTOS_OPENAI_MODEL` no servidor.
- [ ] Testar limite de payload, origem não autorizada, token ausente/inválido e timeout da OpenAI.
- [ ] Testar MCP com Base44 real, token de menor privilégio, paginação, filtro de arquivamento, sanitização e falha fechada.
- [ ] Testar agente com Base44 real, somente leitura, determinismo, entidades arquivadas e ausência de execução de commands.
- [ ] Confirmar criação/atualização/arquivamento e registro de `EventoSistema` nos fluxos autorizados.
- [ ] Confirmar que `EventoSistema` é append-only na prática, inclusive sem update/delete disponíveis ao perfil de aplicação.

## Rollback e credenciais

- [ ] Registrar versão anterior do frontend/API e manter rollback do projeto Vercel preparado.
- [ ] Definir critério de rollback: falha de autenticação, RLS, gateway, MCP/agente ou corrupção de auditoria.
- [ ] Testar retorno para a versão anterior sem alterar schemas de forma irreversível.
- [ ] Rotacionar tokens de integração antes da janela de produção, quando aplicável.
- [ ] Revogar tokens antigos após confirmar a versão estável.
- [ ] Registrar responsáveis, horário, evidências e autorização para cada etapa.

## Gate de decisão

- Estes itens são gates obrigatórios de homologação: schemas Base44 publicados; RLS validada com usuários reais de teste; variáveis da Vercel configuradas; sete funcionalidades de IA testadas; MCP e agente testados contra Base44 real; `EventoSistema` real verificado; tokens rotacionados e revogados conforme plano; rollback testado.
- [ ] Todas as validações pendentes acima foram executadas em homologação.
- [ ] As pendências de auditoria, RLS, persistência de IA e fonte Base44 real foram resolvidas ou formalmente aceitas pelo responsável técnico.
- [ ] Só então marcar a release como aprovada para produção.
