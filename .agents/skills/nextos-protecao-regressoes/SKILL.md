---
name: nextos-protecao-regressoes
description: Protecao obrigatoria contra regressoes em toda alteracao de codigo, interface, services, commands, cache, desempenho, requisicoes, automacoes, schemas e integracoes do Next OS (React/Vite e Base44). Usar antes, durante e apos qualquer correcao, otimizacao, refatoracao, alteracao de status, salvamento, upload ou entrega, para preservar comportamentos existentes, exigir testes de fluxos relacionados e bloquear publicacoes inseguras.
---

# Next OS — protecao obrigatoria contra regressoes

**Regra principal:** nao quebrar o que ja funciona. Se uma funcionalidade precisar mudar, preservar os contratos e efeitos existentes ate comprovar, com testes, o comportamento novo. Uma solicitacao para acelerar salvamentos ou requisicoes **nao** autoriza simplificar regras de negocio, omitir validacoes, remover automacoes ou trocar consistencia por velocidade aparente.

## Sequencia obrigatoria em qualquer mudanca

1. **Ler primeiro:** `AGENTS.md`, `.agents/skills/nextos-alteracao-segura/SKILL.md`, esta skill e `references/matriz-regressao.md`. Verificar `git status` e o escopo solicitado. Em pedido so de documentacao, nao tocar no runtime nem nos dados reais.
2. **Mapear impacto:** localizar arquivos, consumidores, services/commands, entidades e schemas Base44, RLS, empresas/usuarios, caches, efeitos colaterais, triggers, persistencia, uploads, Drive, agenda e portal relacionados. Listar explicitamente o que deve continuar funcionando; consultar documentacao e testes existentes.
3. **Registrar linha de base antes de editar:** identificar versao/commit e resultados atuais dos testes pertinentes; separar falhas preexistentes das novas. Quando disponivel, criar checkpoint restauravel no Base44 antes de uma mudanca operacional. Nao declarar sucesso com base apenas em compilar.
4. **Definir contrato e plano:** especificar estado inicial, acao, alteracao persistida no servidor, resposta/feedback na tela, dependencias automaticas e estados de erro/retry. Planejar menor patch possivel, criterios de aceite e testes de regressao antes de alterar.
5. **Modificar com isolamento:** preservar assinaturas, dados, permissoes, entidades, status, acoes relacionadas e compatibilidade. Nao refatorar em massa, alterar cache global, concorrencia, tratamento de erros ou camada de escrita para corrigir um atraso local sem avaliar todos os consumidores. Nao instalar dependencias ou mexer em Secrets sem autorizacao.
6. **Testar a correcao e os vizinhos:** incluir ou atualizar teste que reproduza o defeito anterior e proteja o comportamento esperado, executar testes unitarios/integrados dos componentes e fluxos afetados e, quando a mudanca for transversal, a suite apropriada. Rodar `npm run lint`, `npm run build`, `npm run typecheck` e `npm run test:frontend` conforme aplicavel; para funcoes backend, usar `npm run test:functions` quando disponivel. Registrar comandos e falhas, sem esconder testes com `skip`, reduzir assertivas ou atualizar snapshots sem justificativa.
7. **Validar persistencia e navegacao:** conferir o resultado no backend/consulta subsequente, outra tela e apos recarregar; simular clique duplo, resposta fora de ordem, rede instavel, troca de app/aba e retorno. Em PWA/mobile, nao apresentar 'salvo', 'aprovado' ou 'publicado' como definitivo antes de confirmacao do servidor.
8. **Decidir GO/NO-GO:** se aparecer regressao, nova falha, perda de dados, efeito colateral ausente, alteracao fora do escopo ou validacao critica indisponivel, **parar, nao publicar, restaurar o patch quando seguro** e descrever a pendencia. Falhas preexistentes documentadas nao podem piorar; excecao de risco exige aprovacao explicita do responsavel.
9. **Entregar evidencia:** relatar arquivos alterados, contratos preservados, teste antes/depois, pontos nao verificados, riscos, plano de reversao e autorizacao de publicacao. Nunca afirmar '100% corrigido' sem QA real. Nunca fazer publicacao/rollback de dados reais sem autorizacao.

## Invariantes que nenhuma otimizacao pode violar

- **Persistencia real:** atualizacao de responsavel/status/agenda altera somente campos intencionados, preserva campos legados e fica gravada ao reabrir a tela; feedback imediato pode indicar 'salvando', nao sucesso falso.
- **Integridade e concorrencia:** respostas antigas nao sobrescrevem versoes novas; erro de rede nao vira lista vazia; cache nao vaza entre empresas/usuarios e so e invalidado/reconciliado apos writes confirmados.
- **Idempotencia:** reenvio, clique duplo e retry nao duplicam tarefa, compromisso, entregavel, arquivo ou cobranca; falha parcial nao apaga uma operacao principal ja confirmada.
- **Automacoes e efeitos:** finalizar gravacao, pauta, roteiros, agendamento e upload preserva geracoes/vinculos, status corretos e sincronizacoes existentes; 'agendar' nao significa 'realizar'.
- **Seguranca e dados:** preservar RLS, perfis, tenant, PIN/portal, autorizacoes, trilha de eventos existente e integracoes. Nunca remover permissao, validacao ou auditoria para reduzir latencia.
- **Contrato externo:** nao mudar silenciosamente rotas, payloads, retornos, links compartilhados, PDF, Drive ou API/MCP. Nao introduzir novas escritas diretas fora dos gateways e commands autorizados.

## Evidencia minima exigida na conclusao

Informar: **solicitacao e escopo; arquivos modificados; comportamento anterior preservado; teste que reproduzia o defeito; testes executados e resultados; regressao nova (sim/nao/nao verificada); comportamento mobile/rede; pendencias; checkpoint/rollback; pronto para publicacao (sim/nao)**.

Verificar os cenarios especificos e criterios de aceite em [`references/matriz-regressao.md`](references/matriz-regressao.md). A skill orienta o processo, mas nao substitui testes automatizados, QA autenticado ou bloqueios efetivos de deploy.
