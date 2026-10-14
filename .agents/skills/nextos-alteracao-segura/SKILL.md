---
name: nextos-alteracao-segura
description: Orientar alterações seguras, pequenas e verificáveis no Next OS. Usar ao planejar ou executar mudanças em código, configurações, fluxos ou entidades Base44 deste repositório, especialmente quando houver dependências entre arquivos, dados e funcionalidades.
---

# Alteração segura no Next OS

## Fluxo obrigatório

**Aplicar conjuntamente a Skill `.agents/skills/nextos-protecao-regressoes/SKILL.md` e sua matriz de regressão. A implementação não pode ser liberada para publicação quando houver nova regressão ou verificação crítica pendente.**

1. Ler integralmente o `AGENTS.md` da raiz antes de iniciar a análise.
2. Analisar os arquivos envolvidos e seus consumidores, imports, chamadas e efeitos no fluxo existente.
3. Identificar e analisar todas as entidades Base44 relacionadas. Verificar schemas, campos, enums, permissões, vínculos e operações usadas antes de propor qualquer alteração.
4. Apresentar um plano antes de editar. Informar objetivo, arquivos e entidades afetados, riscos, limites de escopo e validações previstas.
5. Fazer a menor alteração possível para atender ao pedido, mantendo-a testável e reversível e preservando as funcionalidades existentes.
6. Não realizar refatorações, exclusões de funcionalidade ou ampliações de escopo que não tenham sido solicitadas.
7. Interromper e solicitar autorização quando a mudança exigir alterar entidades Base44, excluir funcionalidades, instalar dependências ou ampliar materialmente o escopo aprovado.
8. Executar `npm run build` e `npm run lint` após as alterações. Se o ambiente impedir a execução, registrar o comando, o erro e a validação pendente sem instalar dependências automaticamente.
9. Ao concluir, informar todos os arquivos alterados, os testes e comandos executados com seus resultados e qualquer risco ou pendência restante.
