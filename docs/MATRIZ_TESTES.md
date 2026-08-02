# Matriz de testes e validações

| Área | Comando reutilizado | Critério |
| --- | --- | --- |
| Typecheck principal | `npm.cmd run typecheck` | sem diagnóstico TypeScript |
| Lint principal | `npm.cmd run lint` | ESLint sem erro |
| Build principal | `npm.cmd run build` | Vite gera build |
| MCP typecheck | `npm.cmd --prefix mcp/next-os-mcp run typecheck` | sem diagnóstico |
| MCP somente leitura | `npm.cmd --prefix mcp/next-os-mcp run lint` | verificador read-only aprovado |
| MCP testes | `npm.cmd --prefix mcp/next-os-mcp test` | contrato, sanitização e arquivamento aprovados |
| Agente typecheck | `npm.cmd --prefix mcp/next-os-agent run typecheck` | sem diagnóstico |
| Agente somente leitura | `npm.cmd --prefix mcp/next-os-agent run lint` | verificador read-only aprovado |
| Agente testes | `npm.cmd --prefix mcp/next-os-agent test` | sugestões determinísticas aprovadas |
| Integridade do patch | `git diff --check` | sem whitespace inválido |
| Segredos | busca no script de validação | nenhum padrão em arquivo do projeto |

## Execução

Use `powershell -ExecutionPolicy Bypass -File .codex/validate.ps1`. O resultado deve distinguir aprovação, falha de código e bloqueio do ambiente. Nenhum teste desta matriz autoriza instalar dependências ou alterar runtime.

## Última execução desta consolidação

- Typecheck e lint principais: aprovados.
- Testes frontend: 218 aprovados; Functions: 136 aprovados.
- Build principal: aprovado fora do sandbox; a primeira execução confinada falhou antes da compilação com `spawn EPERM` do esbuild.
- Typecheck/lint/testes do MCP e do agente: aprovados (9 testes MCP e 14 sugestões determinísticas do agente).
- `git diff --check`: aprovado; avisos de normalização LF/CRLF são não bloqueantes.
- Busca de segredos: nenhum padrão encontrado.
- QA visual temporário: cinco PDFs sintéticos de 3, 3, 6, 4 e 4 páginas renderizados com Poppler e inspecionados; nenhum artefato temporário foi mantido.
