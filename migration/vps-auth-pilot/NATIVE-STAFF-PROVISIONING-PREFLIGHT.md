# Preflight de primeiro titular (sem ativação)

O preflight é uma função estritamente local e de leitura. Aceita somente uma
seleção explícita por ID de empresa, usuário e perfil; o e-mail corrobora a
identidade, nunca seleciona nem vincula uma conta. Não serve como autenticação,
autorização, prova de titularidade do Google ou permissão para executar SQL.

Os dois insumos privados são a projeção histórica cifrada e uma leitura atual
autorizada de `Empresa`, `User` e `UsuarioAcesso`, com contagens independentes
revisadas, além do inventário completo e atual de identidades do destino
(incluindo desativadas). Não é permitido apresentar amostra como inventário.
O chamador deve comprovar a origem desses três insumos e os limites de
paginação; a função não faz chamadas de rede e não verifica essa proveniência.
As comparações preservam o papel do perfil, os módulos e as categorias originais,
inclusive quando a empresa é de plataforma. Qualquer divergência requer revisão
protegida, não atualização automática; não aceitar e-mail como substituto do ID.

O recorte deliberadamente recusa todos os admins, identidades administrativas
da origem e titulares com mais de uma empresa ativa. Destina-se ao primeiro
teste de um titular não administrativo. O resultado em memória é privado:
contém identificadores, e-mail e ACL, não deve sair em logs, tickets, chats
ou Git. Só define identidade e vínculo **desativados**; não inclui hash, token,
sessão, credencial, convite ou mutação de gates. A projeção ACL não substitui
o payload canônico de perfil, e as duas indicações de leitura não portam outros
grants.

Próxima fase, separadamente revisada: conferir de novo os insumos e o inventário
sob transação no banco isolado, aplicar a rotina autorizada de provisionamento
e habilitar um titular verificado somente quando a entrega protegida de
convite estiver pronta. O serviço de emissão é separado do de resgate;
o código vai apenas para o titular, nunca em logs ou URL. Manter primeiro
acesso desligado até lá. Não usar o preflight para corrigir colisões nem
substituir a homologação com Google real.

Teste: `node --test migration/vps-auth-pilot/native-staff-provisioning-preflight.test.mjs`
com Node 24 e apenas dados fictícios.
