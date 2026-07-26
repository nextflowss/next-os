# Validação final — Next OS

Data da revisão: 2026-07-26  
Escopo: preparação de release candidate, sem deploy, acesso a dados reais ou alteração de entidades Base44.

## Resultado das validações

| Verificação | Resultado | Evidência/observação |
| --- | --- | --- |
| Typecheck principal | Aprovado | `npm.cmd run typecheck` terminou sem diagnósticos. |
| Lint principal | Aprovado | `npm.cmd run lint` terminou sem erros. |
| Build principal | Aprovado com validação fora do sandbox | No sandbox, `vite build` falhou antes da compilação com `spawn EPERM`; repetido fora do sandbox, terminou com código 0. |
| Typecheck, lint e testes MCP | Aprovados | Typecheck sem diagnósticos; verificador read-only aprovado; 9 testes aprovados. |
| Typecheck, lint e testes agente | Aprovados | Typecheck sem diagnósticos; verificador read-only aprovado; 14 sugestões determinísticas aprovadas. |
| Testes gateway | Aprovados | `npm.cmd run test:gateway`; 5 testes aprovados. |
| `git diff --check` | Aprovado | Nenhum erro de whitespace. |
| Busca básica de segredos | Aprovada | Nenhum padrão de chave privada ou token `sk-...` encontrado nos arquivos versionados. |

O comando consolidado `.codex/validate.ps1` retornou falha apenas por causa do bloqueio de sandbox no build. A repetição do build com a permissão adequada passou. Nenhuma dependência foi instalada e nenhum dado real foi acessado.

## Controles revisados

- O frontend usa `src/services/ai/nextosAIGateway.js` e `/api/nextos-ai`; não foram encontradas chamadas runtime a `Core.InvokeLLM` ou dependência runtime de `generateRoteiroIA`.
- O gateway mantém CORS por allowlist (`NEXTOS_ALLOWED_ORIGINS`), autenticação por Bearer validada com `base44.auth.me()`, limite de corpo de 96 KB, limite de prompt/mensagens, timeout OpenAI de 25 s e respostas de erro sanitizadas.
- O modelo é lido em `gateway/handler.js`, no servidor, de `NEXTOS_OPENAI_MODEL`; a chave OpenAI só é usada em `api/nextos-ai.js`/gateway.
- MCP e agente têm verificadores read-only aprovados, usam limites de leitura, filtram arquivados e não expõem stack traces nos testes.
- O adaptador Base44 do MCP usa token de usuário, `requiresAuth: false` no SDK com autorização efetiva delegada à RLS, filtro `arquivado: false`, paginação e timeout de 5 s.
- Os comandos operacionais principais delegam mutações aos services e registram `EventoSistema` quando o fluxo passa pela fronteira auditada. O arquivamento é o fluxo normal para as entidades com campos de arquivamento.

## Achados e bloqueios

1. A auditoria não é universal: a documentação e o código delimitam o piloto, e há exceções/fluxos fora da mesma garantia. O writer de `EventoSistema` pode falhar depois da mutação e apenas registrar aviso; não há atomicidade/outbox comprovada.
2. Há escritas diretas de `ConversaIA` e `MensagemIA` em `src/features/os/centralIA/centralIAActions.js`; o serviço `src/features/os/roteiros/conversaIAService.js` também mantém persistência própria, sem command nominal comum.
3. `deleteConversa` marca a conversa como `status: "excluida"`, enquanto outro fluxo usa `arquivada`; isso não comprova arquivamento consistente para todos os fluxos de IA.
4. Os schemas Base44 têm RLS vazia ou ausente em pontos sensíveis: `AppConfig` não declara RLS; `Cliente`, `Contrato`, `CicloMensal`, `PecaConteudo` e `Tarefa` têm create/read permissivos; `ConversaIA`, `MensagemIA` e `RegistroIA` também têm create permissivo. A semântica efetiva precisa ser testada em homologação.
5. MCP e agente ainda podem operar com fixtures por padrão e não há teste contra Base44 real nesta revisão.
6. O teste automatizado do gateway cobre cinco operações representativas; a validação das sete funcionalidades de IA, autenticação e RLS reais permanece pendente de homologação.

Conclusão: as verificações automatizadas locais estão aprovadas, mas os achados acima impedem declarar o Next OS aprovado para produção. Não foram feitas correções de runtime porque são estruturais e fora do escopo seguro desta preparação.
