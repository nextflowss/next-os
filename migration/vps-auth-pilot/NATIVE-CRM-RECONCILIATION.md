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

## Lifecycle follow-up candidate
Original authorized-data Cliente create, update, archive and restore use the
canonical client table, original access policy, CRM readiness gate and explicit
read/write grants. Commercial can create/update; archive/restore require the
original admin permission. Canonical data, listing projection and HMAC command
receipt commit together; archive is soft. The native facade generates an ID
when the original UI omits it. Replay with the same ID is safe; a new ID after
an uncertain response is not automatically deduplicated.

Apply native-crm-lifecycle-schema.sql after native-crm-schema.sql to a reviewed
target. The restricted operational role additionally needs USAGE on
nextos_read_model; SELECT on crm_gate, crm_write_grant, staff_client_grant,
client_summary, crm_lifecycle_command; INSERT(company_id,client_id,payload)
and UPDATE(payload,revision) on client; INSERT(company_id,client_id,
display_name,person_type,status,archived) and UPDATE(display_name,person_type,
status,archived) on client_summary; INSERT(company_id,command_id,actor_id,
action,client_id,fingerprint,revision) on crm_lifecycle_command. Never grant
gate changes, DELETE, or owner privileges. QA uses disposable PostgreSQL.
No production schema, grants, Drive onboarding or browser mutation QA here.
