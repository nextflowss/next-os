# Primeiro acesso do administrador da plataforma — candidato isolado

O perfil preparado do único administrador de plataforma permanece desativado por padrão. Este candidato acrescenta uma aprovação de ativação **privada, nominal, de uso único e de até cinco minutos** ao login Google de principal. Produção, usuários administrativos de outros tenants e fluxos de convite comuns não podem usar essa aprovação. A migração não cria grant, não grava perfil, não prepara aprovação, não publica rota e não concede privilégios.

- Execute somente no candidato isolado, após schemas nativos de CRM, operações, autenticação, federação, fluxo social e principal, como o mesmo dono dos dois procedimentos de sessão existentes. Banco, permissões e papel de execução são controles distintos.
- Um operador autorizado precisa verificar evidência independente e autêntica do subject estável na identidade Google aprovada, autorizar nominalmente o mesmo grant e revisão, reconhecer o perfil original/identidade/empresa/versão e comparar os hashes do JSONB UTF-8 revisado da ACL e política da empresa. E-mail, seleção de primeiro administrador, token fornecido em chat ou decodificação de JWT sem verificação não são evidência. A disponibilidade real dessa evidência e da sessão de operador não é estabelecida pelo candidato.
- Use exclusivamente o fluxo já segregado `/auth/platform/start/google`, com grant configurado privadamente no servidor e a verificação existente de assinatura, issuer, audience, PKCE, nonce, navegador e validade. Não abra um prazo de cinco minutos antes de confirmar o retorno HTTPS no browser e de o titular poder autenticar. O SQL interno revalida o grant, subject, reserva, aprovação, empresa plataforma, perfil original ativo, vínculo único desativado e inexistência de outra federação ou sessão.
- A ativação e vinculação Google, mudança de versão credencial, remoção do hash de senha, emissão de sessão de até quinze minutos e prova correspondente são atômicas. Um erro reverte a ativação; a aprovação consumida não reabilita um perfil desativado depois. A via social comum não emite sessão da identidade reservada, inclusive após revogação do grant e mesmo se o guard do aplicativo estiver ausente. Preserve a reserva revogada para evitar downgrade.
- Não acrescente grants diretos ao papel do emissor. As assinaturas/ACLs das duas funções em uso são preservadas e o helper novo é privado. Para interromper antes da ativação, revogue a revisão/reserva nominal; para revogar confiança após ativação, use a revogação controlada do grant/vínculo e sessões. Não apague reserva nem restaure dados inteiros.
- QA: `native-platform-principal-activation-pg16-single.py` em cluster local descartável criado com `initdb` e binário de PostgreSQL 16. Valida a suíte preexistente e a candidata, incluindo falha após tentativa de ativar, downgrade, limite e ACL. Os testes HTTP existentes validam callback e prova JWT com chaves fictícias. Nenhum desses testes afirma autenticação Google real ou prontidão pública.

## Ponte a partir do comprovante sem privilégios

Em banco isolado, aplique depois desta migração
`native-platform-principal-digest-activation.sql` como o mesmo dono.
A tabela de indicação recebe apenas o digest SHA-256 confirmado da
identidade Google (não o subject bruto, e-mail, token nem código de retorno),
o destino revisado e a versão e digests de permissões originais. Não
conceder acesso a essa tabela ao papel de runtime.

Salve a indicação sem `armed_at` e sem `expires_at`. Não execute
`arm_principal_digest_nomination` até homologar a operação necessária,
verificar a página privada no navegador do titular e avisá-lo. O operador
confere também a revisão de origem mais recente. O comprovante não é uma
concessão: somente um novo OIDC verificado, iniciado na sessão privada de
ativação, pode validar o mesmo digest. Caso o perfil ou a empresa não
cumpram os controles de prontidão, a transação deve negar e preservar a
revisão. Não usar a autorização de prova de identidade para expor o painel.

A opção candidata `privatePlatform` recebe apenas resolvedores confiáveis
da sessão efêmera de ativação e da indicação já armada. A tela
`/auth/platform/verify` só renderiza com sessão verificada, e POST/retorno
exigem o mesmo navegador e uma aprovação vigente. O serviço deve isolar
essa fase do login comum e, após consumir a indicação, distinguir a
autenticação recorrente de um principal já ativo. Sem configuração
adicional, a tela não existe. Não reutilizar a sessão de prova já consumida.

## Candidato de transporte privado com mTLS

A opção `privatePlatformActivation:true` é separada do serviço público,
exige `platformPrincipal:true` e `googleOnly:true`, e é incompatível com o
resgate comum de convites e com sandbox. **Não trocar o contêiner de www
por este listener**: ele exige certificado de cliente em toda conexão.
O certificado do navegador deve ter sido emitido para o dispositivo
confirmado e ter chave exclusiva do titular; não reutilizar certificados ou
sessões do ensaio de prova. Só se aplica ao hostname canônico
`nextflowss.com` e ao listener TLS direto por loopback 127.0.0.1, sem
Traefik nem cabeçalhos de encaminhamento. Antes de configurar confirme o
certificado do servidor e o callback canônico no cliente OAuth real. O
listener não cria acesso de rede. Um canal privado novo precisa de
autorização própria; não reutilize túnel vencido.

O operador entrega como credencial protegida de systemd
`platform-private-mtls` um JSON com exatamente `approvalRef` (UUID nominal
já revisado), `clientCa` (um PEM de CA de cliente dedicado) e
`clientFingerprint` (SHA-256 hex minúsculo do certificado DER do
navegador). A chave da CA e a chave do dispositivo não entram nesta
credencial. O runtime cruza mTLS, folha exata, sessão do fluxo e a consulta
booleana do PostgreSQL a cada etapa. O SQL de ativação existente ainda
confere identidade Google, vínculo, escopo, vigência e consumo atômico.
Não inserir sujeito Google bruto nem copiar credenciais para chat.

Antes da migração opcional `native-private-platform-mtls.sql`, confirme
a função emissora existente e provisione separadamente a role técnica
`nextos_app_google_principal` se ausente: login direto sem INHERIT, sem
membership, sem SUPERUSER, CREATEDB, CREATEROLE, REPLICATION ou BYPASSRLS
e sem propriedade/DDL. Use uma credencial nova e exclusiva (64 hex)
injetada no servidor como `db-google_principal`, nunca inline. A role
recebe CONNECT no banco revisado, USAGE somente no esquema
`nextos_platform`, e EXECUTE exclusivamente nas funções existentes
`issue_google_principal_session(uuid,text,text,text,timestamptz)` e
`is_configured_google_principal(uuid,text,text)`, além da consulta
booleana opcional da migração. Nenhum SELECT em tabela, capacidade de armar
aprovação ou papel administrativo é concedido pelo runtime. Instâncias
sem a opção mantêm sua allowlist anterior: não compartilhar uma role
ampliada com um launcher antigo. Não armar sem handoff e verificação
prévia do navegador. Reverter parando só o listener privado e revogando
a revisão nominal; a produção existente permanece intacta.

Limite: esta opção só abre a primeira ativação. Uma aprovação consumida
não habilita automaticamente login recorrente no mesmo listener. O
caminho recorrente do principal e a validação real com o navegador do
titular precisam ser homologados separadamente antes de uso operacional.

### Nome canônico na ativação privada

Para validar a sessão no mesmo nome que a versão `www` do navegador, defina
`privatePlatformOrigin: "https://www.nextflowss.com"` **apenas** no runtime
dedicado de ativação por mTLS. A configuração normal e o default do candidato
continuam inalterados. Verifique que o certificado do servidor cobre o nome
escolhido e que o cliente OAuth usado aceita exatamente
`https://www.nextflowss.com/auth/callback/google`. O SNI, Host, referência
de sessão revisada e callback devem corresponder ao mesmo nome. Não amplie
o escopo do cookie e não faça redirecionamento apex→www no meio do fluxo.

Isso não publica a rota no Traefik nem configura login administrativo
recorrente. Mantenha a ligação privada e o certificado do titular ainda não
provisionados fora da configuração pública. Não arme a autorização até
validar o acesso direto do navegador correto e avisar o titular.
