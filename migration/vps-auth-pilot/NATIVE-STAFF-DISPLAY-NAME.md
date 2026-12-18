# Nome de exibição nativo — candidato desativado por padrão

O cadastro canônico (JSON usado em aprovações de identidade) não se altera.
Somente a lista administrativa da empresa pode mostrar o nome de exibição
versionado; não substitui o nome usado por outros módulos, e não altera e-mail,
credenciais, permissões, papéis, convites ou estados. Apenas titular ativo
não-admin e da mesma empresa pode ser alvo; o editor precisa do acesso nativo
ativo a Usuários e Acessos. Não há fallback de escrita para o Base44.

O esquema opcional cria duas tabelas, sem grants ou alterações em tabelas
existentes. A projeção contém apenas par empresa/perfil, nome e revisão
positiva. O recibo de auditoria contém escopo/revisão, referência
pseudonimizada do operador e hora, sem o valor do nome. Ambos registros são
somente append e confirmados na mesma transação serializável. Sem auditoria,
rollback. A revisão 0 significa âncora sem alteração; somente a revisão
esperada pode ser avançada. Se o cliente perder a resposta, deve reler antes de
tentar de novo. Um conflito não é confirmação.

O launcher privado aceita `staffDisplayNameEdit: true` apenas no arquivo
`settings` protegido, no banco isolado `nextos_migration_*`. A opção vem
desligada e não abre conexão nova nem lê credencial por padrão. Quando ativa,
exige `db-staff_display` independente, em arquivo protegido entregue por
systemd, para o papel próprio `nextos_app_staff_display` sobre o socket
local. No `--check` e no startup, valida as permissões efetivas por coluna,
independência do papel e o vínculo auditável por chaves recíprocas no banco;
qualquer desvio fecha o startup sem expor credenciais. O launcher continua
checando todos os papéis base do runtime unificado, mesmo se a única página
exercitada for Usuários; não exige gates de outros módulos para a edição
nominal, apenas a empresa legível e o acesso administrativo real.

A capacidade de SQL precisa das leituras mínimas de escopo já usadas pelo
servidor (colunas de identidade, sessão, vínculo, perfil e empresa, sem hash de
senha), SELECT apenas
`company_id,profile_id,revision,display_name` e INSERT dos mesmos campos
na projeção, SELECT apenas `company_id,profile_id,revision` e INSERT
`company_id,profile_id,revision,actor_ref` no recibo. Sem UPDATE, DELETE,
TRUNCATE, ownership da projeção/recibo, novos grants em identidade/membership
ou alteração do payload original. Grants herdados de PUBLIC (inclusive
TEMP do banco e EXECUTE de rotinas de negócio com schema visível) reprovam
o check. Revisar isso somente no banco isolado, sem revogação em produção.
O arquivo SQL não aplica nenhum grant. Quando a projeção não pode ser lida,
revalidar a sessão no caminho original e mostrar o nome de origem sem
controle de edição. Escrita nunca volta para o papel operacional geral.

A renovação Google combinada pública em `www` fica incompatível com este
opt-in nesta revisão. A função é só visual e não altera o provedor, mas
a composição combinada ainda precisa prova real de sessão de admin, isolamento,
ausência de efeitos no emissor Google, ACL do pool dedicado e retenção de
nomes. Não habilite modificando os gates do login.

São exigidos QA concorrente e repetição no PostgreSQL isolado e teste da UI
com a política real de sessão antes de qualquer configuração de instalação.
Para reverter UX e API, retire a opção e preserve as tabelas e o histórico;
não REVOKE permissões de outros módulos e não apague dados reais.
