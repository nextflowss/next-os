# Next OS MCP (somente leitura)

Servidor MCP local por `stdio` para consultas limitadas e sanitizadas. Ele não altera entidades, RLS, telas, dados ou configurações Base44. As respostas passam por allowlist de campos e as agregações são calculadas localmente.

## Fontes de dados e autenticação

`NEXTOS_DATA_SOURCE=fixtures` é o padrão e não acessa a rede. Para `NEXTOS_DATA_SOURCE=base44`, o adaptador cria o cliente Base44 com `NEXTOS_BASE44_USER_TOKEN`; portanto a RLS e a segurança de campo são aplicadas como para esse usuário. Não há service role, login/senha, chamadas de função backend, nem uso de `asServiceRole`.

As únicas variáveis de configuração são:

| Variável | Quando é exigida | Uso |
| --- | --- | --- |
| `NEXTOS_MCP_ACCESS_TOKEN` | Sempre | Protege a inicialização local do MCP; mínimo de 16 caracteres. |
| `NEXTOS_DATA_SOURCE` | Opcional | `fixtures` (padrão) ou `base44`. |
| `NEXTOS_BASE44_APP_ID` | Apenas `base44` | Identifica o app Base44. |
| `NEXTOS_BASE44_USER_TOKEN` | Apenas `base44` | Token de usuário, nunca registrado, exibido ou versionado. |

O adaptador só chama `filter` e `get` das entidades permitidas. Listas usam `filter({ arquivado: false }, "-created_date", limit, skip)`, com página máxima de 50 e timeout de 5 segundos. Uma resposta inválida, timeout, entidade fora da allowlist ou erro do SDK falha fechada; nenhum dado parcial é devolvido.

## Operação segura

Emita um token para um usuário de menor privilégio compatível com a RLS necessária. Guarde-o exclusivamente no cofre/variáveis seguras do processo; nunca em `.env` versionado, prompts ou logs. Faça rotação periódica e revogue o token no provedor Base44 ao desligar acesso, trocar responsável ou suspeitar de exposição. Depois de revogar ou durante um incidente, pare o processo e reinicie com `NEXTOS_DATA_SOURCE=fixtures`; esse modo não consulta dados reais.

Exemplo estrutural, sem segredos:

```json
{
  "mcpServers": {
    "next-os": {
      "command": "node",
      "args": ["C:/Projetos/next-os-github/mcp/next-os-mcp/src/server.mjs"],
      "env": {
        "NEXTOS_MCP_ACCESS_TOKEN": "<cofre-local>",
        "NEXTOS_DATA_SOURCE": "base44",
        "NEXTOS_BASE44_APP_ID": "<app-id>",
        "NEXTOS_BASE44_USER_TOKEN": "<token-de-usuario>"
      }
    }
  }
}
```

## Ferramentas e limites

As onze ferramentas expõem apenas listas, buscas individuais e agregações locais de `Cliente`, `Contrato`, `CicloMensal`, `Tarefa`, `PecaConteudo`, `Financeiro` e `EventoSistema`. Cada lista aceita `limit` de 1 a 20; as leituras internas têm teto absoluto de 50. Campos como contatos, documentos, links, observações, conteúdo de auditoria e credenciais não são retornados.

## Validação

```powershell
npm --prefix mcp/next-os-mcp run typecheck
npm --prefix mcp/next-os-mcp run lint
npm --prefix mcp/next-os-mcp test
```
