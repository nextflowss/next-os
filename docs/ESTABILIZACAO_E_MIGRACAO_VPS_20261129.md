# Estabilização Next OS — auditoria inicial 29/11/2026

## Linha de base e decisão

- Base: `afb59cc1be6a339c0a2535c4a0683e4c6e3251a8` (main). Escopo: código GitHub, sem escrita em produção.
- Inventário de arquivos: 950 blobs; 45 entrypoints de Functions; 73 arquivos de entidades (28 com nomes que sugerem placeholders, **não excluir sem confirmar registros e vínculos**); 4 workflows Base44; 52 arquivos de testes Deno e 166 arquivos de testes Vitest.
- O comando estrito existente inclui 24 dos 52 arquivos de teste Deno. O workflow geral anterior executava 6 arquivos; outros workflows eram condicionais. Isso é lacuna de cobertura, não prova de 28 defeitos.
- Run 45997847765 e PR #9: jobs falham sem etapas. A descrição da PR registra franquia de 2.000 minutos esgotada e renovação em 01/12/2026; estado de cobrança atual não confirmado. Não desativar checks nem publicar sem runner.
- Sete pares de compatibilidade de deploy (os verificados por deployability.test.ts) foram comparados após a mesma normalização de imports/whitespace: iguais.
- Documentos históricos de segurança não substituem estado atual: AppConfig na base já tem RLS false para CRUD. Sem validação autenticada, não afirmar que todos os tenants estão isolados.

## Correções iniciais

1. PWA: isolamento dos caches versionados, fallback somente do shell próprio, resposta de erro válida e claim após limpeza. Manifesto público global preservado; sem mudança em PIN, sessão ou dados.
2. Gateway: preservar recursos confirmados do mesmo lote quando uma retentativa transitória termina em erro de transporte; propagar erro para recursos não confirmados, preservar erros de permissão e rejeitar todo lote após 401/403. Sem repetir writes ou alterar schemas, autenticação, credenciais ou regras de negócio.
3. CI: preservar comando Deno estrito, adicionar execução de todos os testes de runtime (com --no-check já usado para imports legados), testes frontend, build/lint/typecheck e MCP/agente. Trigger geral push main + PR main + manual, concorrência cancelando jobs obsoletos. Workflows especializados permanecem. Nenhum teste retirado ou assertiva enfraquecida.

Validação dirigida em V8 isolado com mocks: service worker 11/11 e gateway 4/4 após patch. Baseline worker 3/11 e gateway 2/4. Não equivale à execução Vitest/CI nem teste autenticado. Suíte completa, build, lint, typecheck, iPhone/PWA, dados reais e integração externa: não executados. **NO-GO para merge/deploy até validação.**

## Gates de estabilização (antes de migrar)

- [ ] Restaurar runner e executar CI/validar falhas reais; medir baseline de tempo de resposta.
- [ ] PR #9: revisar diff contra main atual, testar PDF gerado pelo app, preservar marca, cabeçalho e rodapé.
- [ ] Homologação com dois tenants e usuários de papéis distintos: autenticação, PIN, autorização, RLS, cache, revogação e tentativas de acesso cruzado.
- [ ] Contrato -> ciclo -> tarefas -> pauta/roteiros -> gravação -> edição -> publicação -> entregáveis -> portal -> renovação. Testar reload, retry, clique duplicado, agenda, arquivamento e recorrência.
- [ ] Financeiro: baixas, parcelas, estorno, reprogramação, recibos, cobranças e aceite de contrato. Nenhum disparo/cobrança real em homologação.
- [ ] Integrações: Drive/Calendar/Meta/WhatsApp UAZAPI/Stripe/OpenAI/push. Credenciais e ambiente de teste isolados.
- [ ] Auditoria, outbox, idempotência, concorrência, permissões e persistência real; verificar pendências atuais do MCP local/remoto.
- [ ] Auditar entidade por entidade, placeholder por placeholder, funções/rotas e workflows; corrigir em PRs pequenas com evidências.

## Migração proposta para VPS (não implementada)

Preservar React/Vite e as telas; extrair contratos de dados e autenticação atrás de adaptador interno. Backend próprio (Node/TypeScript ou Deno conforme piloto), PostgreSQL com isolamento por empresa, fila/worker persistente (Redis opcional), API REST, agendamentos e webhooks, segredos somente no servidor, proxy HTTPS e backups. Não simplesmente remover SDK ou servir dist: hoje SDK/plug-in Vite, entidades, autenticação, Functions Deno, conectores e workflows dependem de Base44.

1. Inventário de contratos de API/entidades, schemas e relações; classificar placeholders, dependências do SDK, permissões, automações e integrações. Exportação consistente dos dados e arquivos/referências; preservar IDs e vínculos; não migrar dados sensíveis sem autorização e estratégia.
2. Laboratório isolado com dados fictícios: compatibilidade de API, auth/PIN, RBAC/RLS e serviços de negócio; testes de paridade.
3. Implementar serviços por domínio, workers e webhooks; substituir dependências Base44 por interfaces e adapters próprios sem reescrever interface inteira.
4. Homologação, backup/restauração, comparação de contagens/saldos/vínculos; OAuth, URLs de callback, tokens e credenciais por tenant. Não copiar tokens sem avaliar validade/consentimento; renovar sessões se necessário.
5. Deploy Docker Compose, TLS, firewall, monitoramento, backup externo e atualização segura. Definir VPS conforme carga medida.
6. Cutover com janela de manutenção, pausa dos jobs antigos, exportação final e reconciliação, DNS e rollback definido. Proibir dois ambientes enviando notificações/cobranças ao mesmo tempo.

Nenhuma nova variável de ambiente é necessária para os patches desta PR. Futuras variáveis da VPS serão especificadas em .env.example e em comandos de provisionamento sem segredos versionados.

Rollback desta entrega: manter main intacta/fechar PR; se publicada futuramente, reverter os commits correspondentes e validar service worker atualizado (cache versionado). Não apagar dados de negócio.
