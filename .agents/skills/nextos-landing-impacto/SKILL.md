---
name: nextos-landing-impacto
description: Projetar, revisar e implementar landing pages comerciais do Next OS com alto impacto visual, narrativa de produto e foco em conversão, preservando a identidade NEXT e a lógica existente. Usar sempre que a tarefa envolver NextOSLanding, páginas de venda, hero, pricing, mockups do produto, copy comercial, responsividade, microinterações ou apresentação pública do Next OS.
---

# Landing pages de alto impacto do Next OS

## Objetivo

Criar páginas que pareçam produto SaaS premium, não template genérico. A prioridade é fazer o visitante entender em poucos segundos o valor do Next OS e enxergar o produto funcionando.

## Regras visuais

1. Evitar sequência longa de cards iguais. Preferir composições editoriais, painéis de produto grandes, sobreposição, profundidade, contraste e ritmo entre seções.
2. Usar a identidade NEXT: base escura, branco forte, rosa como energia principal, ciano como contraponto e roxo apenas como transição. Não transformar a página em arco-íris.
3. O hero deve ter uma ideia dominante, headline curta e visual de produto forte acima da dobra.
4. Mostrar o Next OS com mockups inspirados na interface real. Mockup deve comunicar função, não apenas decorar.
5. Criar sensação de sistema conectado: proposta -> contrato -> financeiro -> projeto/ciclo -> tarefas -> entregáveis -> cliente.
6. Animações devem ser leves, funcionais e respeitar `prefers-reduced-motion`. Não instalar bibliotecas apenas para animação.
7. Mobile não é versão reduzida do desktop: reorganizar hierarquia, reduzir ruído e manter CTA e produto visíveis cedo.
8. Não usar dados pessoais, e-mails ou nomes reais de clientes em páginas públicas. Usar dados fictícios de demonstração.

## Copy e conversão

1. Falar com negócios que vendem e entregam serviços/projetos. Linguagem simples, humana e curta.
2. Começar pelo resultado e pela dor operacional, não pela lista de módulos.
3. Evitar promessas vagas como "revolucione", "transforme" e excesso de "IA" sem explicar o que ela faz.
4. Sempre explicar IA por tarefa concreta: proposta, roteiro, leitura de prioridades, riscos e relatórios.
5. CTAs devem ser claros e consistentes. Priorizar uma ação principal por seção.
6. Pricing deve deixar mensalidade, diferença entre planos e próximo passo fáceis de entender.

## Fluxo obrigatório de trabalho

1. Ler `AGENTS.md` e `nextos-alteracao-segura`.
2. Ler a landing atual por inteiro e mapear dependências funcionais antes de editar.
3. Preservar checkout, integrações, rotas e lógica de negócio salvo autorização explícita.
4. Revisar: hero, narrativa, prova visual, fluxo do produto, IA, financeiro, portal do cliente, pricing, FAQ, CTA final e mobile.
5. Implementar a menor arquitetura capaz de melhorar substancialmente a experiência; pode reestruturar somente a camada visual/copy da landing quando esse for o escopo autorizado.
6. Validar build e lint. Informar arquivos modificados e qualquer risco pendente.

## Checklist de qualidade

- Em 5 segundos dá para entender o que é o Next OS?
- Existe um visual de produto forte acima da dobra?
- A página mostra conexão entre módulos em vez de catálogo de funcionalidades?
- Há variedade de composição entre seções?
- A copy está curta e específica?
- O Business tem valor percebido claro em relação ao Start?
- Há dados pessoais expostos em mockups?
- Desktop e mobile mantêm impacto?
- Checkout e CTAs continuam funcionando?
