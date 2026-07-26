---
name: nextos-preparar-release
description: Preparar uma entrega do Next OS sem publicar, fazer deploy ou alterar runtime fora do escopo aprovado.
---

# Preparar release

Confirme escopo, diff, documentação, validações e pendências. Verifique que não há mudanças funcionais não autorizadas, entidades Base44 alteradas sem análise, Secrets ou arquivos de ambiente versionados. Use `git diff --check` e `.codex/validate.ps1`. Esta Skill não faz commit, push, publicação ou deploy; apenas prepara o checklist e o relatório.
