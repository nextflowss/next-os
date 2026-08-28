# Next OS — Instruções para o Codex

## Escopo

Este repositório é exclusivo do Next OS da NEXT: CRM e clientes, propostas e contratos, financeiro, audiovisual, marketing e tráfego pago, design e produção gráfica terceirizada, sites, sistemas, aplicativos, automações, cursos e treinamentos.

Engenharia civil e Next Empreendimentos estão fora do escopo.

## Arquitetura que deve ser preservada

- A aplicação React/Vite usa Base44 como camada de dados e autenticação.
- Mutações de negócio devem permanecer nos `services` e `commands` centralizados existentes; telas, hooks e integrações não devem criar novas escritas diretas sem análise de impacto.
- `EventoSistema` é a trilha de auditoria append-only. O piloto atual cobre `Trabalho`; a cobertura não deve ser descrita como auditoria universal.
- Arquivamento é preferível a exclusão física quando o schema oferece os campos `arquivado`, `arquivado_em`, `arquivado_por` e `motivo_arquivamento`. Purge físico exige command nominal, confirmação e análise de dependências.
- O MCP em `mcp/next-os-mcp/` é somente leitura e atualmente usa fixtures. O agente em `mcp/next-os-agent/` é determinístico, somente leitura e não grava Base44.
- O MCP e o agente não podem criar escritas, alterar entidades, executar comandos de negócio ou criar subagentes.

## Regras de alteração

1. Ler este arquivo e a Skill `nextos-alteracao-segura` antes de analisar uma mudança. Em tarefas de landing page, página comercial, hero, pricing, mockups públicos ou copy do Next OS, ler também `nextos-landing-impacto`.
2. Mapear consumidores, imports, entidades Base44, schemas, RLS, enums e efeitos antes de editar.
3. Fazer alterações pequenas, testáveis e reversíveis; não remover funcionalidades nem fazer grandes refatorações sem autorização.
4. Não alterar runtime, entidades Base44, telas, serviços ou comandos em tarefas de configuração/documentação.
5. Não instalar dependências, adicionar Secrets, expor credenciais ou versionar arquivos de ambiente.
6. Não criar MCP de escrita, agentes autônomos ou subagentes. Os agentes locais deste projeto são exclusivos do repositório e não criam outros subagentes.
7. Manter o escopo do Next OS separado de outros negócios da NEXT.
8. Informar todos os arquivos modificados e as pendências que permanecerem.

## Validação

Quando aplicável, executar o script único `.codex/validate.ps1`, que reutiliza os comandos existentes:

```powershell
powershell -ExecutionPolicy Bypass -File .codex/validate.ps1
```

Ele cobre typecheck, lint e build principais, typecheck/lint/testes do MCP e do agente, `git diff --check` e procura de padrões óbvios de segredo. Não instalar dependências para contornar falhas; registrar o comando e a limitação.
