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
