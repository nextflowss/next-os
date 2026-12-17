# Callback Google principal (candidato isolado)

A ligação principal não é login padrão. Sem a opção interna
`platformPrincipal: { issuerPool, grantId }` injetada por um chamador de
infraestrutura revisado em `createPrivateHandler`, o POST
`/auth/platform/start/google` responde 404. Não há chave de configuração
no instalador, role ou grants novos, seed, URL pública de operação de
plataforma, nem botão de login alterado. O grant ID nunca vem do navegador.

O POST sem corpo exige mesma origem e navegador sem sessão de equipe.
Cria propósito distinto no state OAuth (prefixo reservado e hash separado)
sem mudar o schema da tabela de estado. O state é consumido uma única vez
por provedor e cookie do navegador. Alterar o propósito, desligar o recurso
entre o início e o retorno ou perder a prova falha sem login padrão.
Provider, nonce, assinatura, audience, tempo e PKCE passam pelo verificador
Google existente. Não há correspondência de identidade por e-mail.

Na volta ao callback canônico, a tentativa principal usa somente seu
emissor SQL dedicado, a associação já verificada e o grant aprovado.
A sessão e a prova duram no máximo 15 minutos. A auditoria e o mecanismo
de revogação já existentes são usados. O mesmo principal, se iniciar o
Google comum separadamente enquanto a configuração está ativa, é recusado
por consulta booleana ao grant fixo do servidor após OIDC verificado. Um
grant revogado ainda reserva esse subject. Ausência/erro da reserva nega
login Google comum até corrigir a configuração, em vez de tratá-lo como
admin da empresa. Outras contas seguem pelo emissor normal. Convite,
checkout e senha não mudam. A única indicação pública nova é
`platformPrincipal:true` em `GET /auth/providers` quando configurado,
sem grant, subject ou outro identificador.

Próximas etapas, separadas e ainda não autorizadas pelo código: executar
fixture no PostgreSQL 16 descartável, provar a menor permissão (somente
EXECUTE nas duas funções, sem acesso às tabelas; papel exclusivo), conferir
o registro nominativo e a aprovação, criar um chamador seguro de
infraestrutura, validar com titular real no TLS canônico e só então ligar
um leitor/rota principal com autorização específica. O código não ativa o
principal, não dá acesso SaaS e não modifica o gate do domínio público.

Teste:
`node --test migration/vps-auth-pilot/native-platform-principal-google.test.mjs migration/vps-auth-pilot/native-platform-principal.test.mjs migration/vps-auth-pilot/native-staff-first-access-http.test.mjs migration/vps-auth-pilot/native-private-runtime.test.mjs`.
O provedor é representado por respostas locais e chaves RSA efêmeras;
nenhum Google real, PostgreSQL, VPS ou dados de produção são utilizados.

## Entrada nativa e configuração privada

A opção de superadmin fica oculta até o servidor indicar a capacidade.
A inicialização privada mantém a opção desligada por padrão. O gate
candidato `platformPrincipal` só é aceito em banco isolado de migração,
com credencial própria e UUID de concessão mantidos no servidor.
A verificação inicial recusa superusuário, proprietários, herança,
acesso a dados de outros schemas e acessos diretos às tabelas de
plataforma. Só mantém as duas funções do emissor. Não cria papéis,
senhas, grants ou convites, nem ativa contas por si. A autorização das
operações da plataforma continua uma etapa distinta desta autenticação.
