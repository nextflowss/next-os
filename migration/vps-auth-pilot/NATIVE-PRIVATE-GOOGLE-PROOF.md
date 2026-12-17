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
