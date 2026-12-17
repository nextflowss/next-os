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
