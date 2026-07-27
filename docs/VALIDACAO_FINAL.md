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
| Testes frontend | Aprovados | `npm.cmd run test:frontend`; 32 testes Vitest aprovados para áudio, PDF, adaptadores e histórico. |
| Testes Base44 Functions | Bloqueio ambiental local | 34 testes Deno mockados foram criados e passaram em `deno check`. O Deno 2.9.4/Windows encerra antes da execução por panic interno de named pipe; o workflow Linux `.github/workflows/test-base44-functions.yml` é a validação oficial após push/PR. |
| `git diff --check` | Aprovado | Nenhum erro de whitespace. |
| Busca básica de segredos | Aprovada | Nenhum padrão de chave privada ou token `sk-...` encontrado nos arquivos versionados. |

O comando consolidado `.codex/validate.ps1` terminou com código 0 fora do sandbox, onde o `esbuild` pôde iniciar normalmente. Nenhuma dependência foi instalada e nenhum dado real foi acessado.

## Controles revisados

- O frontend usa `src/services/ai/nextosAIClient.js` para invocar as Base44 Functions; não foram encontradas chamadas runtime a `Core.InvokeLLM` nem chamadas diretas à OpenAI no frontend.
- `nextosAI` mantém autenticação Base44, allowlist de operações, limites de prompt/mensagens, timeout OpenAI de 25 s e respostas de erro sanitizadas. `transcribeAudio` mantém autenticação, allowlist de MIME, limite de 12 MB e timeout de 25 s.
- Os modelos são definidos somente no backend por `OPENAI_ROTEIRO_MODEL` e `OPENAI_TRANSCRIPTION_MODEL`, com padrões internos; `OPENAI_API_KEY` é lida somente pelas Functions.
- MCP e agente têm verificadores read-only aprovados, usam limites de leitura, filtram arquivados e não expõem stack traces nos testes.
- O adaptador Base44 do MCP usa token de usuário, `requiresAuth: false` no SDK com autorização efetiva delegada à RLS, filtro `arquivado: false`, paginação e timeout de 5 s.
- As escritas operacionais revisadas passam por services e commands; `ConversaIA` e `MensagemIA` não têm `create`, `update` ou `delete` fora dos services centrais. `EventoSistema` possui somente `create` no writer revisado e permanece append-only no escopo local.
- As mutações de `ConversaIA` e `MensagemIA` agora passam pelos services centrais em `src/services/ia/` e commands nominais em `src/commands/ia/`; não há `create`, `update` ou `delete` dessas entidades fora dos services.
- `ConversaIA.status = "excluida"` permanece a exclusão lógica compatível com registros legados. As listagens normais a ocultam; não há hard delete exposto pela interface. `status = "arquivada"` continua sendo o fluxo de histórico existente.
- Os commands de conversa/mensagem usam a mesma fronteira não bloqueante de `EventoSistema`, com origem, `correlation_id` e `causation_id`. Os snapshots redigem título, última mensagem e conteúdo; prompts, respostas completas e tokens não são duplicados na auditoria.

## Gates obrigatórios de homologação

- Publicar schemas Base44 e validar RLS com usuários reais de teste.
- Configurar Secrets, publicar as Base44 Functions e testar as sete funcionalidades de IA.
- Testar MCP e agente contra Base44 real, verificar `EventoSistema` real e confirmar filtros de arquivamento/legados.
- Validar rotação e revogação dos tokens e executar teste de rollback.

## Achados e bloqueios

1. A auditoria não é universal: a documentação e o código delimitam o piloto, e há exceções/fluxos fora da mesma garantia. Para os commands instrumentados, o writer de `EventoSistema` pode falhar depois da mutação e apenas registrar aviso; não há atomicidade/outbox comprovada.
2. Os schemas Base44 têm RLS vazia ou ausente em pontos sensíveis: `AppConfig` não declara RLS; `Cliente`, `Contrato`, `CicloMensal`, `PecaConteudo` e `Tarefa` têm create/read permissivos; `ConversaIA`, `MensagemIA` e `RegistroIA` também têm create permissivo. A semântica efetiva precisa ser testada em homologação.
3. MCP e agente ainda podem operar com fixtures por padrão e não há teste contra Base44 real nesta revisão.
4. As suítes mockadas cobrem as operações de IA, transcrição, áudio e PDF sem acessar serviços reais. A execução local dos testes Deno permanece bloqueada pelo panic do Deno 2.9.4 no Windows; o workflow Linux precisa ser executado no próximo push/PR. A validação das sete funcionalidades de IA, autenticação e RLS reais permanece pendente de homologação.

Conclusão: as verificações automatizadas locais e a revisão estática estão aprovadas para homologação. Os gates reais acima permanecem pendentes e impedem declarar o Next OS aprovado para produção. Não foram feitas correções de runtime porque os problemas estruturais são fora do escopo seguro desta preparação.

Classificação: **APROVADO PARA HOMOLOGAÇÃO**.
Produção: **NÃO APROVADO PARA PRODUÇÃO** até os testes reais e o checklist de deploy serem concluídos.
