# Recálculo manual de um ciclo não terminal — candidato QA

O censo na VPS confirmou 74 peças em 13 ciclos e zero aptas ao editor
restrito de tema/legenda: 46 peças em sete ciclos terminais; 28 peças
em seis ciclos cujo progresso manual precisa ser reconciliado.
Este candidato não contém fixtures reais nem altera produção.

## Contrato e limites

- Comando por ciclo e empresa nominais, com revisão esperada e chave de
  idempotência. Não recebe ações, fórmulas, status, campos ou objetos de edição
  livres. Administrador interno validado; não concede novos papéis.
- Reproduz o caminho original **recalculate_cycle_graph**, não
  recalculate_piece/recalculate_cycle. Tarefas/agenda/peças do ciclo têm
  limites e relações verificadas; usa as peças depois do cálculo ao apurar
  o ciclo. Preserva override, regra para canceladas e versão dos hashes.
- Primeiro monta o plano completo e falha sem gravar se alguma peça
  entra/sai de aprovação/publicação/estado terminal, muda status ou
  proveniência protegida, exigir evento humano, se existir projeto
  vinculado (o legado poderia lançar custo), ou se ciclo atual, efetivo ou
  calculado for terminal. Estado humano preexistente intacto não é um
  novo ato humano. Ninguém remove essa verificação para liberar uma tela.
- Cliente e contrato canônicos são conferidos. Nenhuma chamada de aprovação,
  publicação, movimentação financeira, provedor, integração nem agendamento.
- Depois do plano, atualiza apenas campos automáticos calculados,
  revisões e timestamps; recibo atômico com campos/IDs internos do evento
  original, sem copiar dados ou textos de trabalho. Falha de auditoria
  ou persistência causa rollback. Repetição devolve o recibo já concluído;
  comando diferente com revisão antiga é recusado. Retorno separa ciclos/
  peças alterados, percentual, override, efeitos protegidos e replay.
- Gate por empresa+ciclo padrão falso e vazio; migrations somente QA, sem
  grants, segredo, configurações, endpoint, workers ou alterações de UI.
  O adapter não é importado pelo runtime.

## Concorrência e implantação

O adapter usa READ COMMITTED e dois cercos antes de ler o grafo. O lock
NOWAIT da empresa encontra escritores anteriores de novos registros e a FK
imediata impede que um novo registro do mesmo tenant seja confirmado até
o fim da transação. Em seguida, trava (sem esperar) as linhas operacionais
já existentes no tenant; mudanças de ligação de linhas existentes também
ficam cercadas. Não usa lock global, não bloqueia leitores normais nem
depende de todos os writers aceitarem uma nova trava cooperativa. Limite
de 2.000 linhas, aquisição nominal, timeout curto, retry solicitado em
conflito. Em um fluxo real, lock adicional preserva o cliente canônico.
A execução requer a FK validada e não postergável e os caminhos reais
normais de escrita mediados por esse PostgreSQL; não vale sob desvio
privilegiado de replicação ou triggers.

**NO-GO para deploy:** o papel atual (veja native-private-role-grants.sql)
não pode assumir a trava da empresa: permissões de SELECT não concedem
FOR UPDATE em PostgreSQL. A validação segura da sessão precisa fornecer
escopo interno canônico e travado em `loadLockedScope`, ainda sem ligação
ao runtime. Não corrija isso concedendo UPDATE em `read_ready`, perfil,
sessão ou identidade. Próximo passo: uma função tipada com proprietário
NOLOGIN, sem privilégios genéricos, para validar e travar exatamente a
sessão/perfil e âncora permitida, e lock só do gate nominal, com teste de
ACL positivo e negativos. Validar concorrência com duas conexões reais
(uma inclusão e uma mudança de vínculo; banco isolado, sem gravações de
produção), impacto nos writers e visibilidade após refresh. Revisar o
papel constrangido antes de qualquer implantação. Nenhum teste do
adaptador autoriza escrita real ou integrações.

Rollback de QA: descartar schema e checkout isolados. Não há rollback
de produção porque não foi publicada nem executada.
