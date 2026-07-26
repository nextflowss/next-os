# Release candidate — Next OS

## Status

**APROVADO PARA HOMOLOGAÇÃO; NÃO APROVADO PARA PRODUÇÃO.** Os gates de integração e segurança abaixo são obrigatórios antes da produção.

A candidata passou pelas validações locais de typecheck, lint, build (repetido fora do bloqueio do sandbox), MCP, agente, gateway, `git diff --check` e busca básica de segredos. Não houve deploy, instalação de dependências, alteração de runtime ou acesso a dados reais.

## Escopo preservado

Esta etapa não alterou schemas, entidades Base44, RLS, prompts, gateway, runtime ou dependências. Ela centralizou as mutações já existentes de `ConversaIA` e `MensagemIA` em services e commands nominais, adicionou sua auditoria sanitizada e manteve o comportamento visual e os payloads dos históricos.

## Gates obrigatórios antes da produção

- Publicar e validar os schemas e RLS em ambiente de homologação.
- Executar MCP e agente contra Base44 real com credenciais mínimas e confirmar o comportamento read-only.
- Validar as sete funcionalidades de IA e os fluxos de autenticação no ambiente integrado.
- Resolver ou aceitar formalmente a cobertura de auditoria não universal e a possibilidade de falha após mutação. `ConversaIA` e `MensagemIA` estão cobertas por commands próprios, porém sem atomicidade/outbox comprovada.
- Validar em homologação a semântica RLS dos commands de conversa/mensagem. `status = "excluida"` é mantido como exclusão lógica compatível e distinta de `status = "arquivada"`; não houve migração de dados nem hard delete pela interface.
- Confirmar a política de RLS para entidades com regras vazias/ausentes, especialmente `AppConfig`, `Cliente`, `Contrato`, `CicloMensal`, `PecaConteudo`, `Tarefa`, `ConversaIA`, `MensagemIA` e `RegistroIA`.

## Recomendação

**APROVADO PARA HOMOLOGAÇÃO.** Permanece **NÃO APROVADO PARA PRODUÇÃO** até publicar schemas, validar RLS com usuários reais, configurar a Vercel, testar as sete funcionalidades de IA, testar MCP/agente com Base44 real, verificar `EventoSistema` real, validar rotação/revogação de tokens e testar rollback conforme o [CHECKLIST_DEPLOY.md](./CHECKLIST_DEPLOY.md).
