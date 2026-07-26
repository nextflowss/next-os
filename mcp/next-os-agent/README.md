# Agente operacional Next OS (somente leitura)

Motor determinístico para análise operacional local. Ele aceita um provedor com `load()` ou o adaptador `ReadOnlyOperationalDataProvider`, que por sua vez usa somente `list()` do contrato de leitura do MCP. Não importa serviços, comandos, SDK Base44 ou IA.

## Saída

`analyzeOperationalData(provider, { analysisDate: "YYYY-MM-DD" })` devolve sugestões com identificador determinístico, tipo, severidade, título, explicação, evidências por entidade e ID, ação sugerida, módulo e data da análise. A data é obrigatória para manter a reprodução do resultado.

## Regras

Tarefas atrasadas ou sem responsável; peças pendentes ou paradas; contratos sem ciclo aberto; ciclos atrasados; cobranças vencidas; clientes ativos sem contrato ativo; vínculos ativos com registros arquivados; falhas de auditoria; e a consolidação das prioridades do dia.

## Validação

```powershell
npm --prefix mcp/next-os-agent run typecheck
npm --prefix mcp/next-os-agent run lint
npm --prefix mcp/next-os-agent test
```

Para dados reais, falta apenas um adaptador de servidor para `ReadOnlyDataClient`, com credencial mínima de leitura e campos de responsável liberados de forma segura. IA permanece fora desta versão.
