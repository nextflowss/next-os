# Comercial nativo: ativação de workspace (candidato isolado)

O retorno do Stripe e o token do checkout, isoladamente, nunca criam conta.
O serviço realiza a ativação somente depois de o estado OAuth de uso único
estar vinculado à sessão original do checkout, de o backend verificar o
provedor Google e o e-mail confirmado coincidir com aquele solicitado.
O checkout idôneo tem sessão, cliente e assinatura Stripe vinculados no
registro canônico, avaliação de risco limpa e trial vigente ou fatura
confirmada que cubra o período atual. Status "active" sozinho não basta.

Arquivos: `native-sales-entitlement.sql`, `native-sales-entitlement-grants.sql`,
`native-sales-entitlement.mjs` e `native-sales-entitlement.test.mjs`.
Aplicar o SQL só depois dos esquemas de vendas, identidade, vínculo federado
e operação; não reaplicar no banco instalado. O bloco SQL protegido não cria
papéis nem contas e o gate vem desligado. Um segundo SQL adiciona apenas
`USAGE` e `EXECUTE` a papéis técnicos já separados. O papel do Stripe não
recebe a capacidade de ativar; o de callback não lê tabelas financeiras,
não altera gates e não pode emitir acesso por um endpoint de browser genérico.
O registro de vínculo e as FKs fornecem a trilha durável do provisionamento,
sem guardar token OAuth, comprovante bruto, segunda cópia de e-mail ou senha.

O callback recebe o hash do comprovante pelo estado OAuth autenticado,
não pelo callback do navegador. O checkout canônico é bloqueado na mesma
transação durante o provisionamento. Duas sessões de ativação para o mesmo
checkout não criam empresas duplicadas. Contas existentes (inclusive
desativadas), outro usuário Google e outros workspaces nunca são
reaproveitados. Um conflito de unicidade desfaz o conjunto inteiro;
retentativa com o mesmo Google e comprovante só retorna positivo para
o vínculo intacto e autorizado. O novo administrador não recebe a
permissão de administrador da plataforma.

## Limites e portas fechadas

- Novos workspaces comerciais respeitam a capacidade de 3/10/20/40 usuários
  internos (Start/Business/Pro/Pro Max), incluindo o administrador inicial.
  Um vínculo de equipe habilitado ocupa vaga antes do primeiro acesso; desativar
  libera vaga. O contador é transacional e isolado por empresa. Sessões do
  portal não são vínculos de equipe e não entram no limite. Os limites
  armazenados das empresas legadas e o escopo de convites permanecem intactos.
  Esta regra não habilita emissão, reenvio ou remoção de convites na interface.


- `workspace_activation_available` e `workspace_provisioned` só saem da
  camada interna depois de validar o token do checkout com o estado pago
  canônico. Diferenciam aptidão do provisionamento efetivamente persistido,
  não autenticam o usuário. Nenhum dos dois é público como função SQL.
- `workspace_billing_allows_access` é uma guarda suplementar que retorna
  `NULL` para empresas fora deste fluxo, verdadeiro para um workspace
  comercial vigente e falso para um vínculo cancelado, inadimplente,
  expirado ou sob retenção. Sem grants nem uso automático. O fluxo principal
  ainda deve consultar essa guarda em todas as rotas de dados, portal,
  sessões existentes, workers e agendamentos, mantendo as demais
  autorizações. Para não suspender clientes indevidamente, confirmar a
  política existente de atraso/recuperação (D0/D3/D5/D7), suspensão
  manual e operações de recuperação antes de habilitar. Esta camada não
  interfere nas empresas legadas nem substitui o dunning existente.
- Nunca habilitar `legacy_reconciled` com base em amostras. Conciliar
  assinatura, cliente, workspace e tentativas de checkout em aberto
  legadas, com os dois escritores comerciais parados na transição.
- Só usar uma conta Stripe de teste isolada para conferência do ciclo
  todo: confira preços BRL, assinatura, trial, fatura paga, renovação,
  atraso, suspensão, cancelamento e revogação. Este pacote não foi
  instalado em VPS/prod e não toca Stripe, Base44, DNS ou tráfego.
- A recuperação do primeiro acesso por e-mail sem comprovante original
  não está implementada nesta revisão. Não reutilizar convite da equipe
  nem associar pelo e-mail sozinho. Usar recuperação verificada com
  emissão controlada, prazo e auditoria antes de migrar links.
- Reversão inicial: manter gate desligado, desconhecer as rotas novas
  no runtime e não derrubar estruturas/dados. Após qualquer uso real o
  rollback precisa reconciliar Stripe e as contas criadas, nunca apagar
  cliente, fatura, workspace ou identidade.

Teste com a versão de PGlite já fixada no CI (`0.3.16`): execute
`node --test migration/vps-auth-pilot/native-sales-entitlement.test.mjs`
num checkout de teste que inclua a migração do armazenamento comercial.
O teste carrega as migrações reais no PostgreSQL embutido (17.5), vazio,
cria compradores fictícios e usa papéis distintos. Não substitui a prova
do PostgreSQL 16 na VPS nem do fluxo Google e Stripe em sandbox.
