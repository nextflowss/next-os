---
name: sda-desenvolvimento-seguro
description: "SDA e o protocolo obrigatorio de desenvolvimento seguro de qualquer funcionalidade, correcao, integracao, refatoracao, otimizacao, migracao ou publicacao. Ler antes de alterar codigo, servicos, schemas, auth, MCP, banco, API, UI e automacoes; protege fluxos existentes contra regressoes."
---

# SDA — Protocolo de Desenvolvimento Seguro (obrigatorio)

## Prioridade
Toda demanda de programacao segue esta ordem: **preservar seguranca e integridade dos dados > preservar regras de negocio e funcionalidades existentes > corrigir a causa raiz > otimizar performance/custo > refinamentos visuais**. Respeitar as regras mais restritivas de `AGENTS.md` e demais Skills locais. Esta prioridade nao autoriza ignorar instrucoes superiores ou o pedido do usuario.

## Fluxo obrigatorio
1. **DIAGNOSTICAR:** ler `AGENTS.md`, `README.md`, Skills do projeto, codigo, services/commands, schemas e scripts antes de editar. Confirmar a stack real. Nao confundir hipotese com causa comprovada.
2. **DEFINIR:** registrar pedido, criterios de aceite, comportamento atual, modulos e perfis afetados, permissoes, tenants e fluxos que nao podem sofrer alteracao.
3. **MAPEAR IMPACTO:** rastrear importacoes, consumidores, automacoes, eventos, filas, APIs, cache, persistencia, integrações, autenticacao e RLS. Evitar corrigir um fluxo quebrando outro.
4. **BASELINE/ROLLBACK:** registrar erro e verificacoes atuais, diff existente, plano de reversao e checkpoint/branch quando disponivel. Nao sobrescrever alteracoes externas. Pedir autorizacao antes de exclusao, migracao irreversivel ou escrita em massa na producao.
5. **PLANEJAR:** escolher o menor patch reversivel e manter contratos e padroes existentes. Evitar refatoracoes globais e novas dependencias nao necessarias.
6. **IMPLEMENTAR:** preservar servicos centralizados, regras de negocio, automacoes, autorizacao no backend e isolamento de empresas. Tratar idempotencia, repeticao de clique, condicoes de corrida, lentidao da rede e erros. Confirmacao visual nao substitui persistencia real.
7. **TESTAR:** executar o que existir no projeto: lint, typecheck, testes e build. Validar fluxo solicitado e regressao dos consumidores, reload, sair/voltar, retry, clique duplicado, mobile e papeis distintos. Para Drive, IA, WhatsApp e APIs externas, verificar resposta real do provedor ou registrar NAO VERIFICADO.
8. **DECIDIR:** falha critica nova, inconsistencia de dados, perda de permissao, vazamento multi-tenant ou validacao critica indisponivel = **NO-GO / NAO PUBLICAR**. Nao desligar testes para aprovar. Nao mascarar erros.
9. **RELATAR:** causa raiz (comprovada ou hipotese), arquivos alterados, resultado por teste (PASSOU/FALHOU/NAO EXECUTADO), efeitos colaterais, riscos, plano de reversao e situacao real (somente planejado, alterado, commitado ou publicado).

## Modo analise
Quando a solicitacao for apenas estudar, auditar, explicar, propor ou comparar: **NAO ALTERAR** codigo, dados, configuracoes ou deploy.

## Casos obrigatorios de regressao
- Dados: salvar -> consultar -> recarregar -> navegar -> voltar; testar falhas e repeticao.
- Auth/RLS: negar acesso indevido e consultar com empresas/perfis diferentes.
- Automacoes: testar eventos, filas, confirmacoes, retries, idempotencia e ausencia de duplicidade.
- Otimizacoes: comparar latencia antes/depois sem eliminar consultas importantes nem criar cache stale.
- Interfaces: verificar desktop/mobile, barra de seguranca, estados de carregamento e notificacoes.
- Publicacao: um build aprovado nao comprova todos os fluxos; nao declarar deploy se nao confirmado.

## Relatorio SDA por entrega
**Modo:** analise ou implementacao. **Causa:** comprovada/hipotese. **Escopo:** caminhos e dependencias. **Criterios de aceite:** satisfeitos/pendentes. **Arquivos:** caminhos. **Testes:** comando -> resultado. **Regressoes:** verificadas/nao verificadas. **Decisao:** GO/NO-GO/ANALISE. **Commit e deploy:** estados reais. **Rollback:** procedimento.

Nunca expor segredos, tokens ou dados pessoais nos relatorios.
