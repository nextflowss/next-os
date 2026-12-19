# Fase 2 — primeira edição nativa de um entregável de projeto
Candidata de QA sobre a árvore pública pós-PR #37. Não é paridade de Entregáveis.
Mantém o editor Base44 original. No bundle nativo, apenas quando compilado
com VITE_NEXTOS_PROJECT_PIECE_METADATA_PREVIEW=true, um botão distinto
permite editar tema e legenda de peça existente em produção/revisão inicial
de projeto não recorrente. O formulário não envia payload do modal antigo.
Em nenhuma compilação a flag concede permissão nem ativa um tenant.

- API same origin: get_project_piece_metadata retorna dois textos e revisão;
  update_project_piece_metadata exige revisão e commandId fixo sob retry.
- A política operacional assinada precisa conter uma concessão `piece.project_metadata`
  específica para empresa, identidade, perfil, digest, papel e `pieceId`.
  A concessão não vale para outras peças, e o servidor verifica o digest canônico
  no PostgreSQL e a revisão antes de salvar. O gate da empresa continua fechado
  por padrão, e não substitui a concessão. Escritas usam a mesma serialização por
  empresa que CRM/Projetos e revalidam a sessão depois de adquirir o bloqueio.
- Sessão SQL e política original, Produção responsável pela peça ou pelo projeto,
  cliente e vínculo canônicos da mesma empresa; status tardio, arquivados,
  peças recorrentes ou vinculadas a ciclos ficam fechados.
- Atualização, revisão e evento/receipt append-only na mesma transação.
  Não grava textos no recibo nem toca aprovação, links, status, quantidade,
  responsáveis, histórico financeiro, automações, upload ou Drive.
- Sem DDL de produção, seeded gates, grants ou testes com dados reais. SQL
  isolado depende de native-operational-schema.sql; por padrão nenhuma empresa
  é habilitada. Caso futuramente aprovado: revisar SELECT na tabela gate e
  SELECT/INSERT restrito na tabela evento, sem UPDATE/DELETE ou propriedade.
  Não alterar permissões de auth, projetos, clientes ou registros.
- QA real roda com PostgreSQL 16 descartável verificado pelo marcador exclusivo,
  com sessão, política efêmera de teste, mesmo transporte da UI e leitura após
  salvar. CI não prova autenticação de titular, permissões do role real, contratos
  em produção nem homologação no navegador conectado.
- GO somente para testes isolados. Para liberação, ainda confirmar os privilégios
  exatos da função de execução, dois operadores concorrentes e os titulares no
  navegador, com backup e reversão. Após homologação nominal, desligar gate e
  tornar bundle anterior antes de interromper processamento deste escopo.
  Preservar as edições já confirmadas e seus recibos; não apagar tabelas/dados.
