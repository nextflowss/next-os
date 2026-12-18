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

A composição candidata pode receber explicitamente
`operational.staffDisplayNameEdit: true` em teste isolado; o launcher
existente não lê essa opção e não foi habilitado. A capacidade de SQL
precisa das leituras de escopo que já existem, SELECT apenas
`company_id,profile_id,revision,display_name` e INSERT dos mesmos campos
na projeção, SELECT apenas `company_id,profile_id,revision` e INSERT
`company_id,profile_id,revision,actor_ref` no recibo. Sem UPDATE, DELETE,
TRUNCATE, ownership da projeção/recibo, novos grants em identidade/membership
ou alteração do payload original. O arquivo SQL não aplica nenhum grant.
Quando a projeção não pode ser lida, mostrar o nome de origem e retirar o
controle de edição; não fingir que uma edição foi mantida sem leitura.

São exigidos QA concorrente e repetição no PostgreSQL isolado e teste da UI
com a política real de sessão antes de qualquer configuração de instalação.
Para reverter UX e API, retire a opção e preserve as tabelas e o histórico;
não REVOKE permissões de outros módulos e não apague dados reais.
