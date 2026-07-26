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

- Typecheck principal, lint principal, typecheck/lint/testes do MCP e typecheck/lint/testes do agente: aprovados.
- `git diff --check`: aprovado, com aviso não bloqueante de normalização LF/CRLF no `AGENTS.md`.
- Busca de segredos: nenhum padrão encontrado.
- Build principal: inconclusivo no sandbox; o Vite/esbuild falhou com `spawn EPERM` antes de compilar.
