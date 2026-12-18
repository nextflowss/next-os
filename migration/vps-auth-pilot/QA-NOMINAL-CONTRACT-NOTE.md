# QA: observações internas em um contrato (sem liberação geral)
Baseline de produção `a89531bc3fdc2bca1665a4b35c6bf1cfad2c58b6` / árvore `d19531b10219a888d4a961432a009112d9a2ca1d`. Somente candidato; não publicado.

- A tela original de Contratos pode montar um editor separado se o build nativo usar `VITE_NEXTOS_CONTRACT_NOTE_PREVIEW=true`. A disponibilidade depende do servidor: sem comprovação, o controle não aparece.
- O runtime aceita uma única indicação explícita `contractNoteAuthorization` (empresa, identidade, perfil administrativo, contrato e SHA-256 do perfil operacional exato). Só no banco operacional e origem canônica HTTPS, com login Google-only e sem sandbox/ativação. Ausência da configuração fecha as duas operações. Nenhum segredo, identidade ou documento real neste candidato.
- A indicação não altera o gate genérico de Contrato: o gate existente precisa estar explicitamente **false**. Não se abre criar/editar termos/arquivar/restaurar. A alteração é apenas `observacoes`, com data e revisão. Bloqueia contrato arquivado, encerrado, registro inválido, contexto não conciliado e ator divergente; nenhum documento, aceite, cobrança, renovação ou integração é disparado.
- A sessão, a associação à empresa, o perfil, o registro, a revisão e o recibo HMAC são verificados. Há uma transação com trava da linha e replay idempotente; uma retomada retorna o estado atual, não restaura a versão antiga. Rollback retira alteração e recibo se a confirmação falhar.

## Provas obtidas
- 5 testes Node da nova indicação (incluindo validação de entradas) e regressão da indicação de tarefas; 3 testes React da edição, da indisponibilidade e da atualização depois de revisão antiga.
- PostgreSQL **16.16** isolado de processo único, papel SQL restrito, duas empresas e contratos fictícios: 18 chamadas verificadas, incluindo persistência, escopo, replay, desativação, alterações de perfil, conflitos por revisão e rollback por falha de auditoria. Os demais registros e valores ficaram intactos.
- O executor bloqueou a criação de socket UNIX; não foi possível executar duas conexões concorrentes. O teste de sequência de revisões não é um teste concorrente. Não houve servidor público, homologação com identidade real ou publicação na VPS.

## Antes de promover
Validar candidato e imagem através do Traefik/HTTPS em cópia isolada, executar as disputas de duas conexões no PostgreSQL (uma confirmação e um conflito, sem duplicar recibo), conferir a observação na UI original desktop/mobile após recarregar, verificar backup restaurável e rollback no ambiente de destino. Reavaliar a indicação nominal e manter o gate genérico bloqueado. Não considerar esta entrega como CRUD integral de contratos.
