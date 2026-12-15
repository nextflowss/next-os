# CRM nativo e reconciliação — candidato isolado

Base de desenvolvimento b5b128f; reconciliado com f8d8126 (entregáveis por projeto).
Decisão do proprietário: migrar o sistema completo para nextflowss.com na VPS,
sem dependência de atualização do EVIDA-7, login administrativo sem PIN.

- CI anterior: PostgreSQL/HTTPS unificado aprovado (49428805114); suíte Node
  41 testes aprovados e um arquivo não carregado porque PGlite não estava
  instalado. Corrigido com a dependência de teste já usada pelo importador,
  fixada em 0.3.16 e instalada apenas no runner descartável. Nenhuma mudança
  em package.json, lockfile ou runtime de produção.
- CRM: /os/clientes lista os registros minimizados; detalhe/edição opt-in via
  capability de transação independente. Exige empresa, sessão e papel
  admin/comercial, concessões de leitura e edição e gate de prontidão.
  A tabela canônica preserva o payload original; a projeção é atualizada
  na mesma transação que o registro e o recibo de auditoria. Sem concessão
  automática no importador. Não editar diretamente uma projeção.
- Validação de ativação PF/PJ conforme cliente.commands.js; lista fechada
  dos campos editáveis, sem alteração de Drive, credenciais, IDs e tenant.
  Revisão otimista e recibo pseudonimizado de idempotência. Sem dados
  pessoais no log da mutação. Reversão do patch mediante revert desta
  revisão; nunca apagar dados reais para reverter.
- Reconciliação: comparação offline do conteúdo e dos totais autorizados
  de 13 entidades, incluindo tarefas, ciclos, contratos, financeiro e
  documentos de aceite; checagem de vínculos de empresa e referências.
  Saída agregada, sem dados pessoais. Não é um resultado da reconciliação
  do backup real. Dados legados ambíguos ficam bloqueados para revisão.
- QA: testes de unidade e smoke HTTPS/PG16 estendidos para edição, controle
  de versão, replay, recusa entre empresas e preservação dos entregáveis.
  Consultar Actions para resultado, não presumir aprovação.

Limites: não substitui o frontend React original. Novo cadastro,
arquivamento/restauração, responsáveis, Drive e integrações externas
ainda precisam ser portados e validados. A edição não é habilitada até
reconciliar os registros reais, permissões, política de retenção, papéis
e controles de produção. Nenhum OAuth real, acesso ao terminal/DNS,
backup real, RLS integral, site institucional ou publicação executado.
O candidato mantém /health/ready = 503. NO-GO para produção.
