# Preservação de administradores da plataforma sem ativação

No legado, o papel admin de uma empresa de plataforma não é, por si só, o
administrador principal. `base44/functions/manageNextOSTenants/handler.ts`
exige também `User.role=admin` para a operação protegida. O runtime nativo
atual não oferece um entitlement equivalente verificado no servidor.
Não vincular por e-mail, não simular o principal e não reutilizar a marca de
empresa de plataforma como se ela fosse a autorização completa.

A revisão adiciona uma tabela privada de evidências retidas, sem referências
a sessões, credenciais, memberships, funções de autorização ou convites.
O operador identifica a empresa, o usuário e o perfil pelos IDs originais,
apresenta uma decisão revisada por titular e confere o papel nativo da
origem contra o papel observado atualmente. Os dois snapshots devem ser
autorizados, completos e conferidos antes da chamada. A revisão deve apontar
para uma decisão protegida e verificável, não para um texto entregue por
quem solicita acesso. Os valores de módulos e categorias permanecem os
originais. Não armazenar e-mail, subject, token ou senha na tabela.

`stagePlatformStaffHold` aceita apenas um banco isolado nomeado de migração,
confere a empresa sob bloqueio, recusa identidade já existente e grava
somente a evidência. O SQL recusa duas declarações de principal por empresa
e mantém a tabela sem grants aos processos do Next OS. Nenhuma marca de
evidência cria, promove ou ativa uma identidade. Se a transação for ambígua,
conciliar antes de repetir. Não usar esta tabela como substituto da
autorização da aplicação ou como base automática de concessão.

Próximo gate indispensável: comprovar DDL e transações em PostgreSQL 16
descartável; revisar o registro oficial dos dois titulares administrativos
e implementar no backend o controle explícito de plataforma, com
diferenciação de admin da empresa e principal, auditoria e revogação. Em
seguida, provar login individual e respectivas negações, com convite
protegido e identificador de provedor real. Até lá ambos ficam retidos.

A rota padrão para pessoal não administrativo continua desativada no
provisionamento. Nenhum arquivo desta revisão precisa entrar agora no
runtime. Teste local Node 24: 18 casos, incluindo 5 novos; SQL e cenário de
erro simulados. PostgreSQL, entrega e identidade reais não foram testados.
