# Validação final — Next OS

Data da revisão: 2026-07-26  
Escopo: preparação de release candidate, sem deploy, acesso a dados reais ou alteração de entidades Base44.

## Resultado das validações

| Verificação | Resultado | Evidência/observação |
| --- | --- | --- |
| Typecheck principal | Aprovado | `npm.cmd run typecheck` terminou sem diagnósticos após a centralização de ConversaIA/MensagemIA. |
| Lint principal | Aprovado | `npm.cmd run lint` terminou sem erros. |
| Build principal | Aprovado | No sandbox houve `spawn EPERM` antes da compilação; repetido fora do sandbox, `npm.cmd run build` terminou com código 0. |
| Typecheck, lint e testes MCP | Aprovados | Typecheck sem diagnósticos; verificador read-only aprovado; 9 testes aprovados. |
| Typecheck, lint e testes agente | Aprovados | Typecheck sem diagnósticos; verificador read-only aprovado; 14 sugestões determinísticas aprovadas. |
| Testes gateway | Aprovados | `npm.cmd run test:gateway`; 5 testes aprovados fora do sandbox após o mesmo `spawn EPERM`. |
| `git diff --check` | Aprovado | Nenhum erro de whitespace. |
| Busca básica de segredos | Aprovada | Nenhum padrão de chave privada ou token `sk-...` encontrado nos arquivos versionados. |

O comando consolidado `.codex/validate.ps1` retornou falha apenas por causa do bloqueio de sandbox no build. A repetição do build com a permissão adequada passou. Nenhuma dependência foi instalada e nenhum dado real foi acessado.

## Controles revisados

- O frontend usa `src/services/ai/nextosAIGateway.js` e `/api/nextos-ai`; não foram encontradas chamadas runtime a `Core.InvokeLLM` ou dependência runtime de `generateRoteiroIA`.
- O gateway mantém CORS por allowlist (`NEXTOS_ALLOWED_ORIGINS`), autenticação por Bearer validada com `base44.auth.me()`, limite de corpo de 96 KB, limite de prompt/mensagens, timeout OpenAI de 25 s e respostas de erro sanitizadas.
- O modelo é lido em `gateway/handler.js`, no servidor, de `NEXTOS_OPENAI_MODEL`; a chave OpenAI só é usada em `api/nextos-ai.js`/gateway.
- MCP e agente têm verificadores read-only aprovados, usam limites de leitura, filtram arquivados e não expõem stack traces nos testes.
- O adaptador Base44 do MCP usa token de usuário, `requiresAuth: false` no SDK com autorização efetiva delegada à RLS, filtro `arquivado: false`, paginação e timeout de 5 s.
- As escritas operacionais revisadas passam por services e commands; `ConversaIA` e `MensagemIA` não têm `create`, `update` ou `delete` fora dos services centrais. `EventoSistema` possui somente `create` no writer revisado e permanece append-only no escopo local.
- As mutações de `ConversaIA` e `MensagemIA` agora passam pelos services centrais em `src/services/ia/` e commands nominais em `src/commands/ia/`; não há `create`, `update` ou `delete` dessas entidades fora dos services.
- `ConversaIA.status = "excluida"` permanece a exclusão lógica compatível com registros legados. As listagens normais a ocultam; não há hard delete exposto pela interface. `status = "arquivada"` continua sendo o fluxo de histórico existente.
- Os commands de conversa/mensagem usam a mesma fronteira não bloqueante de `EventoSistema`, com origem, `correlation_id` e `causation_id`. Os snapshots redigem título, última mensagem e conteúdo; prompts, respostas completas e tokens não são duplicados na auditoria.

## Gates obrigatórios de homologação

- Publicar schemas Base44 e validar RLS com usuários reais de teste.
- Configurar variáveis da Vercel e testar as sete funcionalidades de IA.
- Testar MCP e agente contra Base44 real, verificar `EventoSistema` real e confirmar filtros de arquivamento/legados.
- Validar rotação e revogação dos tokens e executar teste de rollback.

## Achados e bloqueios

1. A auditoria não é universal: a documentação e o código delimitam o piloto, e há exceções/fluxos fora da mesma garantia. Para os commands instrumentados, o writer de `EventoSistema` pode falhar depois da mutação e apenas registrar aviso; não há atomicidade/outbox comprovada.
2. Os schemas Base44 têm RLS vazia ou ausente em pontos sensíveis: `AppConfig` não declara RLS; `Cliente`, `Contrato`, `CicloMensal`, `PecaConteudo` e `Tarefa` têm create/read permissivos; `ConversaIA`, `MensagemIA` e `RegistroIA` também têm create permissivo. A semântica efetiva precisa ser testada em homologação.
3. MCP e agente ainda podem operar com fixtures por padrão e não há teste contra Base44 real nesta revisão.
4. O teste automatizado do gateway cobre cinco operações representativas; a validação das sete funcionalidades de IA, autenticação e RLS reais permanece pendente de homologação.

Conclusão: as verificações automatizadas locais e a revisão estática estão aprovadas para homologação. Os gates reais acima permanecem pendentes e impedem declarar o Next OS aprovado para produção. Não foram feitas correções de runtime porque os problemas estruturais são fora do escopo seguro desta preparação.

Classificação: **APROVADO PARA HOMOLOGAÇÃO**.
Produção: **NÃO APROVADO PARA PRODUÇÃO** até os testes reais e o checklist de deploy serem concluídos.
