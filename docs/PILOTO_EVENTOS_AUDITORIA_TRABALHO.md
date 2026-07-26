# Piloto de eventos e auditoria de Trabalho

## Escopo

Este piloto cobre exclusivamente os comandos `CriarTrabalho`, `AtualizarTrabalho` e `ExcluirTrabalho`. `RegistroIA` permanece inalterada e nenhuma outra entidade de negócio é instrumentada.

`EventoSistema` é canônica somente para este recorte. Ela não deve ser apresentada como auditoria universal forte enquanto a Base44 não oferecer, ou o projeto não adotar, transação/outbox e writer backend confiável.

## Fluxo

1. O comando cria um `correlation_id` e classifica a origem como `usuario`, `central_ia`, `automacao`, `agente` ou `funcao_backend`.
2. Update e delete carregam o registro autoritativo por ID antes da mutação.
3. O service de Trabalho executa a mesma criação, atualização ou exclusão física já existente.
4. O serviço central de auditoria aplica allowlist ao snapshot. Textos livres e URLs não são copiados; o evento registra apenas quais desses campos possuíam conteúdo.
5. O serviço cria um `EventoSistema` com antes/depois, ator disponível, origem, comando, correlação e data.

`EventoSistema` não participa da instrumentação e, portanto, sua criação não gera outro evento. Não existe service, command ou fluxo comum para atualizar ou excluir eventos.

## Política de falha

A operação principal continua sendo a autoridade do retorno:

- se a mutação falhar, o command preserva o erro atual e não declara commit;
- se a mutação concluir e a auditoria também concluir, o retorno mantém `success: true` e inclui `meta.audit_status: "recorded"`;
- se a mutação concluir e a auditoria falhar, o retorno continua `success: true`, inclui `operation_committed: true`, `meta.audit_status: "failed"` e warning explícito, além de emitir log estruturado sanitizado;
- não existe `pending_retry` neste piloto, pois não há fila durável ou outbox;
- a UI não deve repetir a mutação quando `operation_committed` for verdadeiro.

Essa política evita transformar uma operação bem-sucedida em falha e duplicá-la por retry. A contrapartida é uma janela conhecida de perda do evento entre o commit da operação e o append da auditoria.

## Append-only e permissões

O schema declara apenas RLS de create/read para admin e não declara update/delete. No código do repositório, somente `auditoriaService.appendTrabalhoEvent` cria `EventoSistema`.

A semântica exata da Base44 para negar de forma absoluta update/delete quando as operações são omitidas ainda precisa ser validada na plataforma. Até existir writer backend comprovado, um cliente admin tecnicamente continua sendo uma fronteira menos forte que a arquitetura final recomendada.

## Dados sanitizados

O snapshot permite somente ID, cliente, nome, slug, categoria, flags de publicação/destaque e ordem. Resumo, desafio, solução, serviços, materiais, resultados, capa e galeria não têm o conteúdo persistido no evento. O ator usa o ID da Base44 quando disponível; o e-mail é mascarado no fallback. Chaves, tokens, objetos de erro, headers e arquivos de ambiente nunca entram no snapshot.
