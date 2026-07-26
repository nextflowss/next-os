# Arquitetura final documentada do Next OS

## Escopo e fronteiras

O repositório contém somente o Next OS. Engenharia civil e Next Empreendimentos não fazem parte do domínio.

| Camada | Responsabilidade | Limite atual |
| --- | --- | --- |
| React/Vite | telas, hooks e composição de fluxos | não é fronteira de autorização |
| `src/commands/` | intenção nominal, execução e resultado | ainda há exceções legadas fora da fronteira |
| `src/services/` | acesso Base44 por entidade e normalização de erros | centralização em evolução |
| Base44 | dados, autenticação, RLS e funções backend | schemas e permissões precisam de homologação |
| `EventoSistema` | auditoria append-only sanitizada | piloto de `Trabalho`, não cobertura universal |
| MCP | consultas agregadas/sanitizadas | somente leitura; usa fixtures |
| agente operacional | sugestões determinísticas | somente leitura; usa dados fictícios |

## Fluxo de mutação e auditoria

O fluxo preferencial é `tela/hook → command nominal → service → Base44`. O piloto de `Trabalho` usa comandos de criação, atualização, arquivamento e restauração para capturar estado autoritativo, gerar correlação e gravar snapshot sanitizado em `EventoSistema`. A entidade de auditoria não é instrumentada por si mesma; exclusão física permanece excepcional e fora da ampliação deste piloto.

Arquivamento é o caminho operacional preferencial quando o schema suporta os campos de arquivamento. Exclusão física é excepcional, nominal e deve verificar dependências, confirmação e auditoria antes de ser ampliada.

## Leitura operacional

O MCP expõe apenas ferramentas de consulta, filtra registros arquivados, limita paginação e remove PII/conteúdo sensível. O agente consome um contrato de leitura, produz sugestões determinísticas e não executa comandos nem grava entidades. Ambos falham fechado quando a fonte real não estiver configurada.

## Segurança e evolução

RLS, credenciais e Secrets permanecem responsabilidade da Base44/ambiente seguro. O desenho futuro pode ampliar a auditoria para backend confiável, outbox e mais entidades, mas não deve ser tratado como implementado até schemas, writer, atomicidade e homologação serem comprovados.
