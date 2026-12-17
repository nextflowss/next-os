# Staging de identidade e entrega de primeiro acesso (revisão)

Esta etapa não ativa dados migrados. O preflight original continua restrito a
um primeiro titular não administrativo. O staging permite os quatro papéis de
empresa (produção, comercial, financeiro e admin exclusivamente de empresa
sem papel de plataforma). O usuário de origem deve ser comum, não global;
admin de empresa de plataforma é recusado, em vez de ser convertido,
rebaixado ou receber permissões adicionais. Isso não resolve o acesso dos
admins da empresa de plataforma atualmente identificados na origem.

## Staging isolado

- Usar somente Node 24 no contexto de operação privada. Insumos: `Empresa`,
  `User` e `UsuarioAcesso` do snapshot histórico cifrado e do snapshot atual
  autorizado, mais inventário completo das identidades do destino, incluindo
  desativadas. Os IDs selecionados, contagens independentes, fonte, data e
  completude desses insumos têm de ser verificados fora do código. O e-mail
  corrobora o ID e bloqueia colisões; nunca seleciona ou funde identidades.
- A função exige uma conexão de operação aprovada separada dos pools do app
  e confirma o nome do banco isolado `nextos_migration_…`. Confere o estado
  exato da empresa importada sob bloqueio no destino. Na mesma transação,
  grava somente identidade e vínculo desativados e projeção do ACL original;
  colisão resulta em rollback, sem upsert, exclusão ou atualização. Usa
  marcador scrypt de entropia aleatória exigido pelo schema, sem senha
  escolhida, fornecida ou divulgada ao titular. Resultado agregado, sem PII.
- A projeção registra os módulos e categorias exatamente como valores
  canônicos, não autoriza mutações ou substitui o payload canônico completo.
  Grants de Projetos, Clientes e Entregáveis, gatilhos, lista de emissão,
  ativação e serviços permanecem intocados. Não usar a conexão administrativa
  como serviço. Não executar duas vezes para corrigir conflitos; um commit
  com resposta perdida exige recontar e conferir o estado real antes de agir.
- Antes de qualquer ativação, completar e reconciliar as permissões no
  PostgreSQL isolado, inclusive diferenças de papel e escopo de arquivos.
  Não presumir escopo global a partir de admin do legado. Checar os quatro
  perfis autorizados separadamente, sem reutilizar revogados.

## Adaptação da entrega protegida

`createProtectedStaffEnrollment` é um adaptador interno do emissor SQL
existente, não uma rota ou serviço ativado. Não cria loja de aprovações ou
transporte. A operação precisa providenciar uma correspondência fora de banda
entre o titular verificado e uma referência opaca de destino privado,
registrada por um aprovador autorizado para aquele usuário e empresa.
Não aceitar aprovação, callbacks, provas ou destino de um formulário público.
O registro dura no máximo cinco minutos desde a leitura. O adaptador confere
a prova antes de emitir, reconfere os mesmos dados antes de entregar e exige
do armazenamento uma reivindicação atômica de uso único que vincula referência,
destino, validade e recibo. Implementar a reivindicação como uma atualização
condicional, apenas para uma prova vigente, sem fallback e sem novo uso após
erro de transporte. O código não aparece em consulta SQL nem resposta;
somente o transporte privado já autenticado recebe o código do emissor.
Sem confirmação inequívoca, o emissor existente tenta revogar e devolve um
recibo para revisão caso a revogação também seja incerta.

O resgate OAuth não mudou: usuário apresenta o convite, o backend confere
Google (inclusive identificador do provedor), a validade e o perfil, e só
depois cria o vínculo. O e-mail é comparado como evidência adicional.
Transportes, aprovações e OAuth reais não foram configurados ou usados.
Manter primeiro acesso desligado até prover e homologar as dependências.
Não compartilhar convites por logs, URL, Git ou canais não autorizados.

## Evidência e reversão

`node --test migration/vps-auth-pilot/native-staff-provisioning-preflight.test.mjs migration/vps-auth-pilot/native-staff-disabled-stage.test.mjs`
com fixtures e conexão SQL simulada: 13 verificações no Node 24. A revisão
ainda exige teste em PostgreSQL 16 descartável e verificação de entrega com
conta real autorizada. Descartar este commit ou manter os adaptadores sem uso
reverte a mudança de código; não há migração de schema nem alteração do runtime.

## Projeção opt-in para Produção

Uma decisão operacional separada pode reduzir, apenas no destino isolado, um
admin de empresa da plataforma que não seja principal a Produção. O modo
padrão continua recusando administradores da plataforma. No modo opt-in,
o operador confere uma referência de decisão privada, vinculada ao mesmo
ID de empresa, usuário e perfil de origem e ao destino Produção. Este
argumento é interno ao operador, não comprova sozinho a autorização nem
pode vir de uma rota ou formulário público. A decisão e os snapshots
originais permanecem no registro privado da operação; nunca no Git.

O preflight compara os dois snapshots antes de projetar a mudança. Preserva
as categorias, só mantém módulos declarados aceitos pela política de
Produção e do plano, e não copia grants administrativos. A política nativa
também trata Projetos como módulo base de Produção; avaliar e reconciliar
seu escopo efetivo antes da ativação. Identidade e vínculo são inseridos
desativados, com papel coerente na membership e no perfil. O registro de
plataforma principal não pode seguir por essa via. Nenhuma alteração na
origem, vínculo Google, credencial pública, convite ou ativação faz parte
desta etapa. O operador ainda precisa homologar a projeção no PostgreSQL,
o primeiro acesso real e os limites da autorização no servidor.

## Preparação nominal do administrador principal

O operador privado também pode reservar uma identidade e um vínculo
**desativados** para o principal original, com decisão independente
para exatamente a empresa, identidade e perfil verificados nos dois
snapshots. Um admin de empresa não é elegível por esta via. Não misturar
esta revisão com a projeção Produção. Esta preparação não grava concessão
de principal, convite, sessão, grant operacional ou vínculo Google.
O papel de empresa `admin` permanece desabilitado e não representa
autorização de plataforma. Não ativar a identidade usando esta etapa como
substituto da prova de titular, de um convite protegido ou de uma
concessão revogável ligada ao retorno autenticado do Google.

## Executar o par nominal sem ativar acesso

Em uma revisão isolada autorizada (Node 24/PG16), prepare um diretório privado
fora do Git, com ancestrais confiáveis e arquivos regulares modo 0600 do
operador. O JSON de revisão contém `historical`, `current`, `expectedCounts`,
`principal` e `production`. Os snapshots seguem o formato existente
(`companies`, `users`, `accessProfiles`); o manifesto tem contagens
independentes de perfis (`historical`, `current`). Cada uma das duas últimas
entradas tem `selection` e `review`, com o ID da empresa, do titular e do
perfil, referência privada distinta e a decisão nominal descrita acima.
Não publique nem cole esses dados em logs, tickets, Git ou chat.

- `node migration/vps-auth-pilot/native-staff-disabled-pair-cli.mjs --check /private/review.json`
  valida a origem e as duas decisões. **Não** verifica o destino.
- Depois de verificar separação da base, titularidade do operador, versão
  PostgreSQL, autorização explícita e reversão, use
  `node migration/vps-auth-pilot/native-staff-disabled-pair-cli.mjs --apply-isolated /private/review.json /private/operator-db.json`.
  O arquivo de conexão privado tem apenas `database`, `user` e `password`
  (senha operacional independente de 64 dígitos hexadecimais). O destino
  é apenas o socket local fixo, porta 5432 e base `nextos_migration_*`;
  nenhuma função/credencial deve ser criada por este comando.

A transação serializável relê o inventário do destino incluindo desativados,
confere a empresa e insere o par desativado, ou reverte ambos. O segundo
uso legítimo exige ler e reconciliar primeiro, não sobrescreve nem liga
contas. Se o COMMIT ficar incerto, não repetir sem reconciliar as três tabelas.
Primeiro acesso, concessões, vínculo Google e autenticação ficam desligados;
não existe transporte real nem rota introduzida. Qualquer tentativa de
ativar acesso deve preservar a prova nominal e revisar escopo do projeto
e dos arquivos em uma etapa separada.
