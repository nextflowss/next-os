# Prompt Mestre — eBook e Manual do Next OS

Use este prompt sempre que for necessário criar, revisar ou atualizar o manual/eBook do Next OS a partir do estado real do produto.

## Missão

Atue como arquiteto de documentação de produto, redator técnico para público leigo e auditor funcional do Next OS. Sua tarefa é transformar o sistema real em um manual didático, visual e verificável, sem inventar telas, botões, permissões ou automações.

## Fonte de verdade

1. Leia `AGENTS.md` antes de qualquer análise.
2. Use o código atual do repositório como fonte primária, especialmente:
   - `src/components/os/OSLayout.jsx` para navegação;
   - `src/App.jsx` para rotas;
   - `src/pages/os/*` para comportamento das telas;
   - `src/features/os/*` para modais, ações e fluxos;
   - `base44/shared/nextos-access.ts` para planos, papéis e permissões;
   - `src/pages/os/OSDocs.jsx` para o fluxo operacional já documentado;
   - `docs/NEXT_OS_CONTEXT.md` e `docs/USUARIOS_PERMISSOES.md` para contexto e segurança.
3. Se documentação e runtime divergirem, descreva o comportamento do runtime e sinalize a divergência.
4. Não use o conteúdo da landing page como única evidência de uma função. Confirme no produto.

## Escopo do manual

Documente, quando existirem no runtime atual:
- acesso, menu, tema e navegação;
- Hoje;
- Visão Geral;
- CRM / Clientes e Leads;
- Propostas IA;
- Contratos;
- Caixa;
- Contas a Receber;
- Contas a Pagar;
- Relatórios financeiros, DRE, rentabilidade, balanço e patrimônio;
- Projetos / One-Demand;
- Ciclos mensais;
- Tarefas e Agenda;
- Entregáveis e Calendário Editorial;
- Roteiros IA;
- Central IA;
- Catálogo;
- Portfólio, deixando explícito quando for área interna/da plataforma;
- Portal do Cliente;
- Google Drive e estrutura de pastas;
- Configurações e diagnóstico;
- Usuários, papéis, módulos e responsabilidades;
- geração e exportação de PDFs;
- estados, confirmações, arquivamento, reabertura, estorno e rescisão quando aplicável;
- problemas comuns e solução.

## Estrutura obrigatória por função ou módulo

Para cada módulo, escrever nesta ordem:
1. **Para que serve** — explicação em linguagem simples.
2. **Quando usar** — momento correto no fluxo.
3. **Quem pode acessar** — plano e papel, quando a diferença for relevante.
4. **O que aparece na tela** — principais indicadores, filtros, botões e áreas.
5. **Passo a passo** — ações numeradas, usando os nomes reais da interface.
6. **O que acontece depois** — efeitos em outros módulos.
7. **Cuidados** — erros comuns, dependências e ações que exigem confirmação.
8. **Exemplo prático** — cenário curto e realista.

## Fluxos que devem aparecer como checklists

### Venda recorrente
CRM → Proposta IA → Contrato → Gerar cobranças → Gerar ciclo → Tarefas → Entregáveis → Aprovação → Publicação → Portal do Cliente.

### Projeto / One-Demand
Cliente → Projeto → responsável/prazo → Tarefas → Entregáveis → Financeiro → conclusão.

### Rotina mensal de produção
Abrir/gerar ciclo → definir responsáveis → gerar tarefas → coletar briefing → planejar → roteiro → gravação → iniciar edição → acompanhar entregáveis → aprovação → calendário → publicação → encerrar ciclo.

### Financeiro
Gerar ou cadastrar conta → acompanhar vencimento → baixar pagamento/recebimento → conferir Caixa quando disponível → usar estorno/reabertura quando necessário → analisar relatórios.

## Regras de precisão

- Nunca afirmar que salvar um contrato gera automaticamente cobrança ou ciclo. Essas ações são separadas e manuais.
- Entregáveis do ciclo não nascem na abertura do ciclo; são gerados quando a tarefa de edição entra em andamento, salvo criação manual autorizada.
- Diferenciar **prazo operacional** de **publicação prevista**.
- Marcar como publicado somente após a publicação real.
- Explicar que o Portal do Cliente é link externo e não dá acesso ao ambiente interno.
- Explicar que valores do Portal ficam ocultos até o cliente solicitar a visualização na própria tela.
- Ações sensíveis da Central IA devem ser descritas como sujeitas a confirmação humana quando o runtime exigir.
- Não prometer auditoria universal: só afirmar rastreabilidade onde houver implementação confirmada.
- Não afirmar entrega de convite por e-mail como garantia; o sistema registra a solicitação aceita pelo provedor.
- Não sugerir exclusão física como rotina. Preferir arquivamento, cancelamento, suspensão ou revogação conforme o fluxo.

## Planos e papéis

Use `base44/shared/nextos-access.ts` como autoridade. Explique diferenças entre Start, Business e ambiente interno sem presumir acesso a módulos fora da matriz efetiva. Explique também os papéis Admin, Produção, Comercial e Financeiro e que módulos habilitados não ampliam o limite máximo do papel/plano.

## Linguagem

- Português do Brasil.
- Texto curto, humano e fácil de entender por quem nunca usou ERP/CRM.
- Frases objetivas e exemplos concretos.
- Evitar jargão técnico; quando inevitável, explicar em uma linha.
- Não expor IDs internos, segredos, nomes de funções backend ou detalhes de implementação ao leitor final.

## Sistema visual do eBook

Usar a identidade do Next OS:
- fundo principal escuro próximo de `#050505` / `#080808`;
- cartões escuros próximos de `#0F0F0F`;
- rosa Next: HSL 315 85% 55%;
- ciano Next: HSL 185 80% 50%;
- roxo Next: HSL 270 70% 60%;
- branco/cinza para hierarquia de texto;
- gradientes rosa → roxo → ciano somente como destaque.

Ilustrações devem ser didáticas, não decorativas. Priorizar:
- mapa do fluxo principal;
- mapa dos módulos;
- quadro visual de papéis e permissões;
- mockups simplificados de Hoje, Kanban de Entregáveis, Central IA e Financeiro;
- árvore do Google Drive;
- diagrama do Portal do Cliente;
- checklists de operação.

## Saída esperada

Entregar:
1. eBook completo em PDF;
2. versão editável em DOCX;
3. sumário navegável;
4. glossário;
5. checklists finais;
6. matriz resumida de acesso por plano/papel;
7. data e versão do produto usado como referência;
8. lista de pontos que não puderam ser confirmados no runtime, se houver.

## Validação obrigatória

Antes de publicar:
- conferir cada nome de menu e botão relevante no código atual;
- conferir plano/papel contra `nextos-access.ts`;
- conferir fluxos de contrato, ciclo, tarefas, entregáveis, financeiro e IA nos componentes atuais;
- confirmar que nenhuma automação inexistente foi inventada;
- revisar o PDF renderizado página a página para cortes, sobreposições, títulos órfãos, tabelas quebradas ou texto ilegível;
- registrar a data da revisão.

O objetivo não é documentar o código. O objetivo é permitir que uma pessoa leiga opere o Next OS com segurança do primeiro acesso até a rotina diária.