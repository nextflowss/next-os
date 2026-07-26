# Release candidate — Next OS

## Status

**RC local preparado; não aprovado para produção e ainda não aprovado para homologação sem executar os gates de integração.**

A candidata passou pelas validações locais de typecheck, lint, build (repetido fora do bloqueio do sandbox), MCP, agente, gateway, `git diff --check` e busca básica de segredos. Não houve deploy, instalação de dependências, alteração de runtime ou acesso a dados reais.

## Escopo preservado

Esta etapa não adicionou funcionalidades, não alterou regras de negócio, schemas ou entidades Base44 e não fez refatoração geral. Foram criados apenas os documentos de preparação de release.

## Bloqueios antes da homologação/produção

- Publicar e validar os schemas e RLS em ambiente de homologação.
- Executar MCP e agente contra Base44 real com credenciais mínimas e confirmar o comportamento read-only.
- Validar as sete funcionalidades de IA e os fluxos de autenticação no ambiente integrado.
- Resolver ou aceitar formalmente a cobertura de auditoria não universal, a possibilidade de falha após mutação e os fluxos de persistência de `ConversaIA`/`MensagemIA` fora de command nominal.
- Uniformizar a política de arquivamento dos fluxos de conversa antes de tratar exclusão lógica como equivalente a arquivamento.
- Confirmar a política de RLS para entidades com regras vazias/ausentes, especialmente `AppConfig`, `Cliente`, `Contrato`, `CicloMensal`, `PecaConteudo`, `Tarefa`, `ConversaIA`, `MensagemIA` e `RegistroIA`.

## Recomendação

**Não aprovado para homologação neste momento.** A recomendação muda para “aprovado para homologação” somente após os gates de integração e segurança do [CHECKLIST_DEPLOY.md](./CHECKLIST_DEPLOY.md) serem executados e os bloqueios acima terem evidência ou aceite formal.
