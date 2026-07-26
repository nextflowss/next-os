# Agente operacional Next OS (somente leitura)

Motor determinístico de análise local. `makeAgentRuntime()` reutiliza diretamente o runtime e o `ReadOnlyDataClient` do MCP: em `fixtures`, analisa dados fictícios; em `base44`, usa o mesmo token de usuário, RLS, timeout, paginação e falha fechada do adaptador Base44. O agente não importa SDK Base44, funções backend, comandos ou operações de escrita.

`analyzeOperationalData(provider, { analysisDate: "YYYY-MM-DD" })` devolve sugestões determinísticas para tarefas, peças, contratos, ciclos, cobranças, clientes, vínculos arquivados e falhas recentes de auditoria. O cálculo é exclusivamente local após a leitura autorizada.

Para dados reais, configure as quatro variáveis documentadas no [README do MCP](../next-os-mcp/README.md), com token de usuário de mínimo privilégio. Em rotação, revogação ou incidente, reinicie com `NEXTOS_DATA_SOURCE=fixtures`; não há fallback automático para evitar qualquer acesso inesperado a dados reais.

```powershell
npm --prefix mcp/next-os-agent run typecheck
npm --prefix mcp/next-os-agent run lint
npm --prefix mcp/next-os-agent test
```
