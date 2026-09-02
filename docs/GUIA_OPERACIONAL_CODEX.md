# Guia operacional do Codex para o Next OS

## Ordem de trabalho

1. Ler `AGENTS.md` e `nextos-alteracao-segura`.
2. Usar `nextos-explorer` para mapear impacto quando houver dúvida de dependências.
3. Usar `nextos-implementer` somente para o escopo autorizado.
4. Usar `nextos-security-reviewer` para RLS, credenciais, auditoria, arquivamento ou exclusões.
5. Usar `nextos-qa` e executar `.codex/validate.ps1`.
6. Usar `nextos-preparar-release` para conferir diff, documentação e pendências.

Os agentes são locais, exclusivos deste repositório e não criam subagentes. O agente e o MCP local de diagnóstico são somente leitura. O MCP remoto OAuth admite escrita controlada exclusivamente pelo gateway autorizado, com confirmação para ações sensíveis e sem exclusão permanente.

## Validação única

```powershell
powershell -ExecutionPolicy Bypass -File .codex/validate.ps1
```

O script reutiliza scripts já declarados em `package.json` dos três projetos. Não instala dependências, não altera `package.json`, não publica e não faz deploy. Também executa `git diff --check` e uma busca conservadora por padrões de credenciais em arquivos rastreados.

## Limites de operação

Não adicionar Secrets ao repositório ou prompts. Não habilitar operações diretas de entidade no MCP. Escritas remotas devem passar por `nextosMCPRead` → `nextosAuthorizedData`, respeitando OAuth, perfil, módulos, empresa, responsabilidade, allowlist, idempotência e auditoria. Finanças, contratos, publicação/aprovação e arquivamento/restauração exigem confirmação; exclusão permanente e purge não são expostos. Não usar o agente local para executar commands. Não afirmar auditoria universal enquanto `EventoSistema` estiver limitada ao piloto e sem garantia de atomicidade/outbox.
