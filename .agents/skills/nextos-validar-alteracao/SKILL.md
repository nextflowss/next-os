---
name: nextos-validar-alteracao
description: Validar uma alteração do Next OS com os comandos existentes e separar sucesso, falha e bloqueio de ambiente.
---

# Validar alteração

Use depois de uma alteração autorizada. Execute `.codex/validate.ps1` quando possível; se precisar, execute os scripts existentes individualmente. Confira typecheck, lint e build principais, typecheck/lint/testes do MCP e agente, `git diff --check` e ausência de segredos versionados. Não instale dependências nem corrija código durante a validação. Relate comando, resultado e pendência.
