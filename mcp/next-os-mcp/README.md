# Next OS MCP (somente leitura)

Servidor MCP local para consultas limitadas e sanitizadas do Next OS. Ele não altera entidades Base44, RLS, telas, dados reais ou configurações do aplicativo.

## Situação atual

- Transporte MCP por `stdio`, apropriado para uso local no Codex; não há endpoint HTTP público.
- Fonte padrão: dados fictícios locais (`fixture`). Nenhum dado real é acessado.
- Autenticação local obrigatória: `NEXTOS_MCP_ACCESS_TOKEN` precisa estar presente no ambiente do processo e ter pelo menos 16 caracteres. O valor não é registrado, exibido ou versionado.
- A autenticação de acesso real à Base44 ainda depende de uma credencial de servidor com escopo estritamente de leitura e de uma decisão sobre o mecanismo suportado pela plataforma. Até essa decisão, qualquer fonte diferente de `fixture` falha fechada.

## Instalação e execução local

Não há dependências adicionais. O projeto usa somente Node.js e os tipos já presentes na raiz do repositório.

No PowerShell, defina temporariamente um valor local e execute:

```powershell
$env:NEXTOS_MCP_ACCESS_TOKEN = "defina-um-valor-local-com-16-ou-mais-caracteres"
npm --prefix mcp/next-os-mcp run health
npm --prefix mcp/next-os-mcp start
```

Variáveis suportadas:

| Variável | Obrigatória | Padrão | Limite |
| --- | --- | --- | --- |
| `NEXTOS_MCP_ACCESS_TOKEN` | Sim | — | não é persistida nem retornada |
| `NEXTOS_MCP_DATA_SOURCE` | Não | `fixture` | somente `fixture` nesta versão |
| `NEXTOS_MCP_MAX_PAGE_SIZE` | Não | `20` | inteiro de 1 a 50 |

## Configuração no Codex

Adicione uma entrada MCP local que execute `node` apontando para o arquivo absoluto `mcp/next-os-mcp/src/server.mjs` e forneça `NEXTOS_MCP_ACCESS_TOKEN` pelo mecanismo seguro de variáveis de ambiente do Codex. Não inclua o valor no repositório, em arquivos de configuração versionados ou em prompts.

Exemplo estrutural, sem valor de segredo:

```json
{
  "mcpServers": {
    "next-os": {
      "command": "node",
      "args": ["C:/Projetos/next-os-github/mcp/next-os-mcp/src/server.mjs"],
      "env": {
        "NEXTOS_MCP_ACCESS_TOKEN": "<fornecido-pelo-ambiente-seguro>"
      }
    }
  }
}
```

## Ferramentas

| Ferramenta | Retorno |
| --- | --- |
| `nextos_get_system_health` | estado local, fonte e teto de página |
| `nextos_get_company_summary` | contagens operacionais agregadas |
| `nextos_list_clients` / `nextos_get_client` | clientes sanitizados |
| `nextos_list_contracts` / `nextos_get_contract` | contratos sanitizados |
| `nextos_list_cycles` | ciclos sanitizados |
| `nextos_list_overdue_tasks` | tarefas abertas com prazo vencido |
| `nextos_list_pending_content` | peças ainda não publicadas |
| `nextos_get_financial_summary` | somente totais e contagens |
| `nextos_get_recent_events` | metadados sanitizados de eventos |

Cada lista aceita `limit`; o teto absoluto é 50, e o teto operacional pode ser menor via `NEXTOS_MCP_MAX_PAGE_SIZE`.

## Limitações e adaptador Base44 pendente

O frontend atual usa `@base44/sdk` com parâmetros de sessão do navegador. Os serviços de domínio existentes também concentram fluxos de escrita e auditoria, por isso não são importados pelo MCP. `src/data/data-client.mjs` define o contrato mínimo de leitura (`list` e `get`); um adaptador Base44 futuro deve implementá-lo com credencial de servidor dedicada, permissões de leitura mínimas, filtro de registros arquivados e os mesmos limites antes de ser habilitado.

As respostas passam por `src/sanitize.mjs`: contatos, documentos, links, observações, conteúdo de auditoria, credenciais e campos internos não fazem parte do contrato MCP. Erros são convertidos para códigos e mensagens fixas, sem stack traces.

## Validações locais

```powershell
npm --prefix mcp/next-os-mcp run typecheck
npm --prefix mcp/next-os-mcp run lint
npm --prefix mcp/next-os-mcp test
```
