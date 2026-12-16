# Autenticação social nativa — candidato isolado
Escopo: Next OS, domínio definitivo https://nextflowss.com, sem PIN administrativo.
Google/Microsoft/Apple usam autorização por código, validação de assinatura RS256,
issuer/audience/nonce/expiração, state de cinco minutos de uso único ligado ao
navegador, PKCE S256 para Google/Microsoft e form_post/segredo ES256 para Apple.
Microsoft exige tenant explícito, incluindo o tenant de contas pessoais quando
autorizado. Os provedores só aparecem na tela React original compartilhada quando
configurados no host. Vínculos federados devem ser provisionados previamente; nunca
criar identidade, vincular por email ou conceder perfil a partir de claims.
A emissão da sessão usa uma função SQL com privilégio EXECUTE dedicado e
verificação de identidade/vínculo ativo. Cookies Secure/HttpOnly, auditoria
minimizada, revogação se auditoria falhar, limite global e state consumido uma vez.
As credenciais ficam exclusivamente no servidor: social.providers recebe Google
clientId/clientSecret; Microsoft clientId/clientSecret/allowedTenants; Apple
clientId/teamId/keyId/privateKey. StatePool e federationPool segregados.
Callbacks exatos: /auth/callback/google, /auth/callback/microsoft, /auth/callback/apple.
Não utilizar credenciais do Drive/Base44. Redigir logs do proxy para não registrar
código de autorização nem query do callback; agendar expiração do state. A
configuração externa e vínculos reais não foram feitos. O fluxo de protocolo
deve ter revisão independente de segurança antes de expor a usuários reais.
QA usa chaves/identidades sintéticas, sem chamadas externas ou credenciais reais;
PG16 testa o fluxo Google com provedor simulado e concessão SQL segregada.
Não é publicação, nem comprovação de login real em qualquer provedor. Sem alteração
de DNS, dados reais ou serviços Hostinger. Reverter revisão de código se necessário.
Referências oficiais:
https://developers.google.com/identity/openid-connect/reference
https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow
https://developer.apple.com/documentation/signinwithapplerestapi/generate-and-validate-tokens

## Primeiro acesso Google (candidato, desligado quando não configurado)

Na prévia, aplique as migrações aditivas native-staff-enrollment-schema.sql e
native-staff-enrollment-flow-upgrade.sql após staff-federated-schema.sql e
native-social-schema.sql. O mesmo cliente de **login da equipe**, separado do Drive,
continua com o callback exato https://nextflowss.com/auth/callback/google. Conceda
à conexão dedicada de `social.enrollmentPool` somente USAGE em `nextos_auth` e
EXECUTE em `redeem_google_staff_invitation(text,text,text,text,text)`. Não conceda
à conexão normal de login ou aos workers. Sem esse pool, o botão não aparece e
o endpoint responde 404. Remover o pool desativa o fluxo sem apagar vínculos.

O adaptador de emissão controlada usa native-staff-invitation-issuer-schema.sql
e native-staff-invitation-issuer.mjs. Outra conexão de menor privilégio recebe
somente EXECUTE nas funções de emissão e revogação, não leitura nem edição dos
convites. A lista de perfis/empresas autorizados fica vazia por padrão; só a
operação de migração que reconciliou o perfil pode habilitar uma combinação.
O convite vence em 30 minutos; bloqueios transacionais impedem dois convites
abertos para o mesmo vínculo, e a revogação usa recibo e empresa. O código vai
somente à função de entrega protegida; erro/resultado incerto de entrega tenta
revogar e devolve recibo para conciliação se a revogação não for confirmada.
Não há canal externo ligado nem rota pública de emissão. A operação precisa
validar um canal que entregue somente ao titular correto, sem logs do código.
Formato da entrada: identificador da empresa seguido de ponto e 32 bytes
aleatórios em base64url sem padding. Envie exclusivamente em canal aprovado,
nunca no URL; armazene no convite somente SHA-256 da parte aleatória, empresa,
identidade autorizada, versão atual da credencial e vencimento. Não invente
convites para usuários importados nem reutilize e-mails sem prova de identidade.
Não registre corpos de pedido nem query dos callbacks no proxy/APM. Registre a
emissão e revogação de convites e defina retenção com o responsável antes de
habilitar; o banco retém a marca transacional de resgate. O retorno não cria
sessão: a conta vinculada entra pela tela normal. Sem mudança no Drive, PIN,
Google Console, produção ou dados reais nesta entrega.
