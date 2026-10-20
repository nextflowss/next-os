# Next OS — Instruções para o Codex

## Protocolo SDA — leitura prioritária

Antes de **qualquer trabalho de programação ou mudança de código**, ler e aplicar a Skill [SDA — Desenvolvimento Seguro](.agents/skills/sda-desenvolvimento-seguro/SKILL.md), **em conjunto** com `nextos-alteracao-segura` e `nextos-protecao-regressoes`. Ordem operacional: preservar segurança e integridade de dados; preservar funcionalidades existentes; diagnosticar e corrigir a causa raiz; só então otimizar velocidade/custo e interface. Registrar impacto, baseline, testes e GO/NO-GO. A regra mais restritiva prevalece. Pedidos de auditoria sem implementação são somente leitura.


## Escopo

Este repositório é exclusivo do Next OS da NEXT: CRM e clientes, propostas e contratos, financeiro, audiovisual, marketing e tráfego pago, design e produção gráfica terceirizada, sites, sistemas, aplicativos, automações, cursos e treinamentos.

Engenharia civil e Next Empreendimentos estão fora do escopo.

## Arquitetura que deve ser preservada

- A aplicação React/Vite usa Base44 como camada de dados e autenticação.
- Mutações de negócio devem permanecer nos `services` e `commands` centralizados existentes; telas, hooks e integrações não devem criar novas escritas diretas sem análise de impacto.
- `EventoSistema` é a trilha de auditoria append-only. O piloto atual cobre `Trabalho`; a cobertura não deve ser descrita como auditoria universal.
- Arquivamento é preferível a exclusão física quando o schema oferece os campos `arquivado`, `arquivado_em`, `arquivado_por` e `motivo_arquivamento`. Purge físico exige command nominal, confirmação e análise de dependências.
- O MCP local em `mcp/next-os-mcp/` é somente leitura e atualmente usa fixtures. O agente em `mcp/next-os-agent/` é determinístico, somente leitura e não grava Base44.
- O MCP remoto OAuth em `base44/mcp/config.json` pode executar escritas controladas somente pelo gateway `nextosMCPRead` → `nextosAuthorizedData`: perfil, módulos, empresa, responsabilidade, allowlist de campos, idempotência e auditoria permanecem obrigatórios. Finanças, contratos, publicação/aprovação e arquivamento/restauração exigem a ferramenta sensível e confirmação explícita. Exclusão permanente e purge são proibidos pelo MCP.

## Regras de alteração

1. Ler este arquivo e OBRIGATORIAMENTE as Skills `nextos-alteracao-segura` e `nextos-protecao-regressoes` antes de analisar ou executar qualquer mudança. Em tarefas de landing page, página comercial, hero, pricing, mockups públicos ou copy do Next OS, ler também `nextos-landing-impacto`.
2. Mapear consumidores, imports, entidades Base44, schemas, RLS, enums e efeitos antes de editar.
3. Fazer alterações pequenas, testáveis e reversíveis; não remover funcionalidades nem fazer grandes refatorações sem autorização.
4. Não alterar runtime, entidades Base44, telas, serviços ou comandos em tarefas de configuração/documentação.
5. Não instalar dependências, adicionar Secrets, expor credenciais ou versionar arquivos de ambiente.
6. Não criar escrita MCP direta em entidades nem ampliar o gateway sem política nominal e testes. O MCP remoto só escreve pelo fluxo controlado descrito acima; agentes autônomos e subagentes continuam proibidos.
7. Manter o escopo do Next OS separado de outros negócios da NEXT.
8. Informar todos os arquivos modificados e as pendências que permanecerem.

## Regra obrigatória de proteção contra regressões

A Skill [`nextos-protecao-regressoes`](.agents/skills/nextos-protecao-regressoes/SKILL.md) e sua [matriz de verificação](.agents/skills/nextos-protecao-regressoes/references/matriz-regressao.md) devem ser aplicadas **antes, durante e depois de toda mudança**. Usar também quando a demanda for otimizar performance, cache, salvamentos, requisições ou automações.

- Registrar baseline, mapear dependências e efeitos e criar checkpoint restaurável quando houver mudança operacional.
- Preservar regras de negócio, efeitos automáticos, persistência de dados, isolamento de empresas, segurança, integrações e contratos existentes.
- Não declarar sucesso apenas por feedback rápido na interface: confirmar gravação real e consistência após recarregar, navegar e repetir requisições.
- Executar testes direcionados e de fluxos dependentes. Falhas preexistentes não podem piorar; nova regressão ou validação crítica indisponível = **NO-GO, não publicar**, salvo exceção explicitamente aprovada e documentada pelo responsável.
- Nunca mascarar problemas com `skip`, remoção de assertivas, dados fictícios ou exclusão de automações. Registrar diffs, resultados, limitações e plano de reversão.
- Estas são exigências processuais aos agentes. Bloqueios técnicos automáticos exigem configuração específica de CI e proteção de branches.

## Validação

Quando aplicável, executar o script único `.codex/validate.ps1`, que reutiliza os comandos existentes:

```powershell
powershell -ExecutionPolicy Bypass -File .codex/validate.ps1
```

Ele cobre typecheck, lint e build principais, typecheck/lint/testes do MCP e do agente, `git diff --check` e procura de padrões óbvios de segredo. Não instalar dependências para contornar falhas; registrar o comando e a limitação.
