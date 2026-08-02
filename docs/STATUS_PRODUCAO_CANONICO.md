# Status canÃ´nico de ProduÃ§Ã£o

Esta entrega introduz a projeÃ§Ã£o idempotente `Tarefa -> PecaConteudo -> CicloMensal`. Ela nÃ£o executa migraÃ§Ã£o em massa e nÃ£o remove campos legados.

| Entidade | Campo canÃ´nico | Compatibilidade legada | Regra temporÃ¡ria |
|---|---|---|---|
| Tarefa | `status` | `concluida` | Commands escrevem `concluida = (status === "concluida")`; leitores decidem pelo enum e usam o boolean apenas quando o enum estiver ausente. |
| PecaConteudo | `status_da_peca` | `publicado` | Commands/engine escrevem `publicado = (status_da_peca === "publicado")`; leitores decidem pelo enum e usam o boolean apenas quando o enum estiver ausente. |
| CicloMensal | `status_do_ciclo` | `saude_do_ciclo` e mÃ©tricas persistidas | O status agregado vem da engine. SaÃºde operacional (`saudavel`, `atencao`, `atrasado`, `bloqueado`, `concluido`) Ã© derivada em selector e nÃ£o substitui o status; a engine grava apenas a projeÃ§Ã£o compatÃ­vel `otimo/bom/atencao/critico` para consumidores legados existentes. |

O enum legado ainda aceita `atrasado` para leitura de registros existentes, mas UI e command impedem novas transicoes para esse valor; atraso passa a ser exibido exclusivamente como saude derivada.

## Responsável operacional canônico

Novas atribuições usam `UsuarioAcesso.id` como relação canônica. `Tarefa` e `PecaConteudo` usam `responsavel_id`; `CicloMensal` preserva e normaliza o campo já existente `responsavel_id`; `Cliente` usa `responsavel_interno_id`. Os campos `responsavel` e `responsavel_interno` permanecem temporariamente como compatibilidade de leitura/exibição, enquanto `responsavel_nome_snapshot` e `responsavel_interno_nome_snapshot` preservam o nome histórico sem substituir o ID.

O gateway autorizado exige perfil ativo, vinculado a um `user_id` nativo e elegível para a área. Categorias de responsabilidade são recomendações operacionais e não ampliam papel, módulo ou permissão. Registros legados não são migrados em massa: continuam visíveis e precisam receber uma relação canônica antes de uma nova alteração operacional. Leads criados por `capturePublicLead` continuam podendo nascer sem responsável; a conversão para cliente operacional exige atribuição.

## TransiÃ§Ãµes e gates

- Tarefa iniciada recebe `data_inicio`; se estiver sem responsÃ¡vel, o command usa o e-mail autenticado.
- Tarefa concluÃ­da recebe `data_conclusao`. Reabrir limpa `data_conclusao` e preserva `data_inicio` como histÃ³rico da primeira execuÃ§Ã£o.
- DependÃªncias pendentes, ausentes ou arquivadas impedem a conclusÃ£o. O status efetivo `bloqueada` pode ser derivado sem reescrever a tarefa.
- AprovaÃ§Ã£o e publicaÃ§Ã£o da peÃ§a exigem confirmaÃ§Ã£o humana. A conclusÃ£o de uma tarefa formal sÃ³ atravessa o gate quando existe `EventoSistema` do command `ConcluirTarefa`, com a mesma correlaÃ§Ã£o e origem `usuario`.
- Cancelamento e arquivamento nÃ£o equivalem a conclusÃ£o. Registros arquivados nÃ£o sÃ£o recalculados.

## Override e reconciliaÃ§Ã£o

Uma alteraÃ§Ã£o explÃ­cita de status da peÃ§a/ciclo cria override somente quando o command identifica uma mudanÃ§a manual. O motor continua calculando `status_automatico_calculado`, sem substituir o valor manual. `resume_automatic_status` remove o override e aplica a sugestÃ£o atual.

O hash `status_recalculo_hash` identifica o snapshot de filhos usado. Repetir o mesmo recÃ¡lculo sequencial nÃ£o grava novamente. A Function bloqueia conjuntos que atinjam 500 registros para nÃ£o calcular dados truncados.

## RemoÃ§Ã£o futura

`concluida`, `publicado`, status legados de peÃ§a, `saude_do_ciclo` e caches agregados sÃ³ podem ser removidos depois de telemetria, relatÃ³rio de divergÃªncias, reconciliaÃ§Ã£o aprovada, janela sem produtores antigos e rollback documentado.
