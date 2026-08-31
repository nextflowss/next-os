---
name: nextos-documentacao
description: Criar, atualizar ou revisar documentação de usuário do Next OS — eBooks, manuais, onboarding, tutoriais, FAQs e checklists — com base no runtime real, linguagem simples e identidade da Next. Use quando o pedido envolver ensinar como operar o Next OS ou explicar suas funções sem alterar o produto.
---

# Documentação do Next OS

1. Leia `AGENTS.md` e `docs/PROMPT_MESTRE_EBOOK_NEXT_OS.md`.
2. Trabalhe em modo somente leitura no produto. Não altere código, entidades, dados ou configurações durante a documentação.
3. Use `.codex/agents/nextos-docs-writer.md` como padrão de redação e `.codex/agents/nextos-docs-auditor.md` para a validação final.
4. Confirme rotas, menu, nomes de botões, planos, papéis e efeitos das ações no código atual antes de afirmar que uma função existe.
5. Estruture cada módulo com: para que serve, quando usar, quem acessa, o que aparece, passo a passo, o que acontece depois, cuidados e exemplo.
6. Use português do Brasil simples e preserve os nomes da interface.
7. Não exponha IDs, segredos, nomes de funções backend ou detalhes internos ao usuário final.
8. Destaque as regras críticas: contrato não dispara cobrança/ciclo ao salvar; entregáveis do ciclo surgem ao iniciar edição; prazo operacional é diferente de publicação prevista; publicação só é confirmada quando ocorre; Portal do Cliente é externo; ações sensíveis da IA podem exigir confirmação.
9. Use a paleta Next e ilustrações explicativas quando o formato permitir.
10. Antes de entregar, audite o material contra `base44/shared/nextos-access.ts`, `src/pages/os/OSDocs.jsx` e os componentes específicos de cada módulo documentado.

## Saídas preferidas

- PDF final para distribuição;
- DOCX editável;
- prompt mestre reutilizável;
- checklists rápidos de rotina;
- lista curta de pontos não confirmados, se existirem.