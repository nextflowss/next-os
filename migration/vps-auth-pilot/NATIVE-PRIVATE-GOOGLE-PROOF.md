# Evidência Google em canal privado, sem conceder acesso

Baseline QA: d232e89. O callback Google ordinário exige um vínculo existente; o
callback de ativação exige uma aprovação prévia. Nenhum deles deve provisionar
um titular novo apenas para descobrir sua identidade Google.

A composição candidata pode receber `privateGoogleProof` apenas no handler
privado Google-only fora da configuração Stripe Sandbox. Não há configuração
persistente nem montagem dessa capacidade no serviço existente. Por padrão, o
início da prova responde 404 e o catálogo de provedores não o anuncia.

O início aceita POST vazio de mesma origem e exige um canal validado pelo
servidor. O retorno usa o callback Google canônico, o verificador OIDC já
existente (PKCE, nonce, assinatura, issuer, audience, tempo), consumo de estado
atômico e o mesmo canal ainda válido. Seu identificador opaco e a finalidade
participam do digest do estado. Nem o canal nem o subject entram em URL,
página, novo cookie ou log. O fluxo não concede sessão, não ativa perfil, não
emite convite e nunca recorre ao login comum.

Contrato do futuro operador:

- `resolvePrivateChannel(req)`: resolve uma sessão privada já verificada, pelo
  servidor, e devolve um identificador canônico de 32 bytes (base64url, 43
  caracteres). A posse de um túnel, e-mail, cabeçalho, corpo ou parâmetro de
  URL não autentica o titular. O emissor real precisa atestar a ligação com
  o titular, escopo da revisão, prazo e revogação. O callback do Google
  precisa conservar acesso à mesma sessão sem tornar cookie de equipe
  menos restritivo.
- `recordVerifiedSubjectOnce({channelRef,issuer,subject})`: grava apenas
  evidência de identidade, atomicamente, conferindo novamente o canal,
  revisão, vigência, revogação e uso único. Deve confirmar sucesso somente
  após commit, limitar a consulta ao operador nominal e nunca mutar papéis.
  Se o retorno for incerto, reconciliar a revisão específica antes de
  reemitir. A aprovação nominativa e o vínculo de dispositivo são separados.

Sem implementação e homologação desses dois recursos no contexto real:
**NO-GO** para convite, ativação e publicação. A reversão do checkpoint QA
é remover a capacidade e conservar a configuração atual, sem migração de
schema, alteração de banco ou exposição pública nesta etapa.

A tela `GET /auth/private-proof` só existe para a sessão privada verificada
e sem sessão de equipe. Não renderiza e-mail, identificador, token ou
referência de canal. O botão inicia apenas a prova; recusa redirecionamento
fora do endpoint Google e do callback canônico. Sem opção configurada, ou
sem a sessão privada, retorna 404. Não criar ingresso público para essa tela.

## Serviço e repositório isolados

`run-native-private-google-proof.mjs` é um processo separado, somente
loopback. Não carrega o banco operacional, credenciais de perfis, portal,
Stripe ou concessão de administrador. Nenhuma rota pública não pode
apontar para esse serviço. Google usa o callback canônico já registrado.
No modo proof-only, um estado OAuth criado pelo login comum é recusado.

Crie o banco dedicado `nextos_proof_*` e aplique
`native-private-google-proof-store.sql` com o proprietário do schema. A
migração não cria usuários de produto, credenciais nem permissões. Um
operador deve configurar um login PostgreSQL separado
`nextos_app_private_proof`, sem herança, proprietário ou acesso direto
às tabelas, com acesso apenas ao banco dedicado, USAGE no schema e
EXECUTE somente nas cinco funções nominadas na migração. Revogue
acesso CREATE/TEMP e confirme o isolamento por banco também no pg_hba.
Nunca conceda a esse login acesso às tabelas de autenticação ou negócios.

A unidade dedicada `nextos-private-proof.service` deve ter seu próprio
usuário sem privilégios, passagem isolada do socket PostgreSQL e
credenciais systemd `settings` (database/port), `database-password`,
`google`, `tls-cert` e `tls-key`. Use arquivos de origem protegidos,
credencial exclusiva e armazenamento cifrado. Faça `--check` antes de
`--serve`; não aprova Google de verdade nem publica DNS. O processo só
escuta em 127.0.0.1 e deve ter encaminhamento de homologação autorizado
e independente, filtrado ao navegador do titular.

O revisor autenticado e autorizado escolhe a revisão nominal do titular
fora da aplicação e grava uma linha privada com referência imutável da
revisão, referência aleatória do canal e hash SHA-256 de um código
aleatório de 32 bytes, base64url sem padding, válido por até cinco
minutos. Não guardar nem transmitir o código em chat, URL, histórico,
logs ou registro de aprovação. Entregue-o pelo canal privado controlado
do titular aprovado, para POST de mesma origem em
`/auth/private-proof/pair`, corpo JSON único `{pairingCode}`. O código
confirma posse da sessão de entrega, não identidade Google nem cargo.
O consumo em PostgreSQL é atômico, de uso único, troca para cookie
HttpOnly Secure de cinco minutos, e devolve apenas o caminho da tela.

A confirmação OAuth grava o digest do subject assinado, não Google
token, código de retorno ou e-mail. A gravação encerra a capacidade de
reusá-la e não provisiona, ativa ou emite sessões de painel. O operador
deve reconciliar a evidência e o vínculo nominativo antes da cerimônia
separada para administrador. CI ou confirmação em ambiente isolado
não substitui uma tentativa real com o titular. Uma falha incerta
não deve ser repetida: consultar a revisão exata antes de emitir outra.

## Variante nominal de e-mail verificado — candidato não montado

A prova original confirma o subject Google que o titular escolheu, sem
solicitar e-mail. Para uma nova prova nominada, o modo opcional
`privateNominalGoogleProof` exige as capacidades abaixo junto com o canal
privado existente. Só pode ser composto com `proofOnly:true` e aceita TLS
direto no loopback, sem cabeçalhos de proxy. Não existe opção no launcher
principal ou no fluxo público. Não é emissão de convite nem ativação.

- `resolveReviewedAddress({channelRef})`: carregar exclusivamente a revisão
  privada, vigente, imutável e já autorizada para a sessão revalidada do
  titular. Retornar `{channelRef, reviewRef, purpose: 'google_nominal_identity_only',
  expectedAddress}` ou negar. `reviewRef` é um identificador aleatório opaco
  de 32 bytes em base64url sem padding; não derive de e-mail ou outro dado
  pessoal. Revogação, expiração, elegibilidade e correspondência ao perfil
  devem ser verificadas na origem autorizadora. Não aceitar corpo, URL,
  claims Google ou parâmetros vindos do navegador como fonte da revisão.
- `recordMatchedSubjectOnce({channelRef, reviewRef, issuer, subjectDigest,
  expectedAddressMatched: true})`: usar escritor isolado e segregado para
  revalidar canal, revisão, vigência e revogação. Consumir e gravar
  atomicamente uma única vez, retornar `true` somente depois do commit.
  Não persistir e-mail Google, subject sem hash, cookies ou códigos.
  Preservar esta evidência separada dos recibos antigos que não fizeram
  verificação nominal. Resposta incerta exige conciliação da revisão antes
  de nova tentativa, nunca fallback.

No modo nominal, só a prova pede o escopo `openid email`. O mesmo
verificador confere assinatura, issuer, audiência, nonce e uso de PKCE e
exige `email_verified: true`. A comparação usa o e-mail previamente
revisado, sem converter aliases, remover pontos ou sufixos de +. O estado
continuará vinculado a navegador, finalidade e canal, e também à revisão
nominada. A comparação é um controle adicional, não vínculo por e-mail.
Não emite sessão nem concede perfil; a decisão nominativa de ativação é
separada e usa o subject autenticado.

O resolvedor e o escritor são contratos injetados; não se fornecem
implementações para conexão real neste candidato. **NO-GO para montar,
enviar convites ou vincular pessoas reais** até a revisão do armazenamento,
do canal de cada titular e a validação operacional. A suíte de regressão
usa provedor local simulado com ID Tokens RSA assinados. O teste não
realizou chamadas ao Google nem alterou a VPS. Reversão: manter a capacidade
desmontada. Não houve migração de banco.

### Armazenamento nominal (candidato somente para prova descartável)

O SQL adicional recusa qualquer banco que não seja um
`nextos_proof_nominal_…` separado do aplicativo ou se o papel da migração não for o proprietário da função-base. Não distribui credenciais nem concede
privilégios. A extensão mantém os recibos legados sem marca nominal;
não permite concluir uma nova cerimônia nominal pelo gravador legado.

No cluster descartável, o procedimento guarda a decisão nominal positiva
e o digest do subject na mesma atualização de uso único. O banco
revalida o canal, a revisão exata, a janela pareada e a revogação; nunca
recebe e-mail. O modo nominal do adaptador requer o resolvedor externo
`resolveNominalAddress({channelRef, reviewRef})` e impede iniciar com a
permissão `EXECUTE` do gravador antigo. Os dois novos wrappers não dão
acesso direto às tabelas. O operador deve revogar primeiro a cerimônia
no banco de prova quando revogar o contexto privado. Um endereço
corrigido exige outra revisão, nunca editar a expectativa de uma revisão
já aberta. Só prepare uma cerimônia quando o canal do titular e a
indicação da conta forem validados por meios independentes.

O launcher principal e o login público continuam inalterados. Apenas o
launcher separado de prova, em TLS loopback direto, aceita a opção
`nominalProof: true` no arquivo de credencial `settings`, exigindo um banco
nominal dedicado. Sem a opção, a configuração legada mantém os dois
campos originais e não lê a credencial adicional. Não exponha esse
listener em proxy, DNS ou ingressos públicos.

O operador deve prover nominalmente a credencial `reviewed-nominal-context`
pelo mecanismo protegido já usado pelo serviço (arquivo regular de
propriedade root:root, modo 0400/0440, sem symlink). É uma revisão
imutável de um único titular, confirmada fora da aplicação, com apenas
`channelRef`, `reviewRef`, `expectedAddress`, `reviewedAtMs` e `expiresAtMs`.
O id de canal e de revisão precisam corresponder às referências opacas
revisadas do banco exclusivo. O intervalo de revisão é de até 20 minutos;
o prazo do canal pareado, revogação do SQL e o state OAuth continuam
aplicáveis e podem ser menores. Uma nova pessoa exige uma nova revisão
e credencial separadas, e o titular autentica com a própria conta em seu
canal privado. Não use o e-mail como prova única, não use contas de
terceiros e não deixe endereço/credencial em terminal, URL, Git ou logs.

O armazenamento e o launcher podem ser verificados juntos com retorno
OAuth sintético assinado e provas reais em PostgreSQL descartável.
Nenhuma montagem, mudança de credencial ou listener de produção foi
realizada. A prova PostgreSQL 16 usa processo single-user sem rede e
confirma rollback e uso único consecutivo; não mede concorrência entre
sessões. Homologação real requer um procedimento privado revisado,
um contexto protegido verdadeiro e a presença de cada titular.
