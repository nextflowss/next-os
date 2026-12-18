# CRM nativo: marcador existente de possível duplicidade

Este candidato **não libera o CRM de escrita**. Introduz uma capacidade
delimitada para o booleano original duplicidade_sinalizada do cadastro já
existente, exibido como aviso de possível duplicidade. Não altera nome, notas,
contato, status, vinculação, permissões, Drive, portal, notificações ou dados
financeiros. Não é deduplicação, mesclagem, cadastro ou exclusão de cliente.
O campo observacoes não é elegível porque pode alimentar prompts de IA.

## Escopo e expectativas

- O runtime mantém o comportamento atual se crmDuplicateMarkerCompany é
  omitido. O valor opcional deve ser o ID de uma única empresa revisada,
  em banco de migração e modo Google-only, sem primeiro acesso, efeitos
  privados de ativação, sandbox ou páginas comerciais auxiliares.
- As duas operações nativas conferem sessão e versão da credencial,
  identidade/membership habilitados, perfil canônico ativo, empresa ativa
  e read_ready=true. Exigem Admin em sua empresa, módulo efetivo Clientes
  e concessão de leitura staff_client_grant. Não reutilizam poder do
  superadministrador em outra empresa. Não requerem crm_write_grant e
  recusam executar se a flag ampla dessa empresa não estiver explicitamente
  desativada. Nenhuma ACL, tabela nova, papel ou origem Base44 foi alterada.
- Alvo já existe e não está arquivado. Snapshot canônico e projeção da lista
  precisam concordar antes de gravar. A projeção minimizada não contém o
  marcador e permanece intacta; a lista CRM original lê o campo canônico.
  Um único UPDATE muda exclusivamente o Boolean e a revisão. A revisão
  esperada evita sobrescrever uma edição mais nova. A operação e o recibo
  original commitam juntos; o recibo de update recebe prefixo reservado e
  fingerprint HMAC. A auditoria existente não registra conteúdo do cliente.
- O controle só aparece quando o servidor anuncia eligibilidade na sessão.
  Não modifica a submissão do formulário original, não realiza atualização
  otimista e reutiliza a mesma intenção se a resposta é incerta. Um replay
  tardio confirma o recibo original e devolve o estado atual, sem desfazer
  uma alteração posterior. Atualização confirmada invalida a lista nativa.

## Abortagem, homologação e reversão

Este commit não substitui o reconcile da origem com o PostgreSQL nem habilita
o gate global. Antes de ativar, o operador deve confirmar o artefato exato,
reconciliar a empresa selecionada e os perfis existentes, executar testes
com os privilégios reais restritos e confirmar o usuário legítimo e o
comportamento da saída/retorno no navegador. O teste PG16 single-user prova
a ACL atual de locking/UPDATE/receipts e o rollback sem auditoria, não uma
corrida de dois clientes nem homologação da VPS. Não habilitar o CRM amplo:
ativação dependente de pasta do Drive, notificações quando aplicáveis,
revogação do portal ao arquivar e retry de novo cadastro são etapas separadas.
Para reverter, remover somente o parâmetro candidato/artefato e manter
toda alteração já auditada, sem apagar a projeção, clientes ou recibos.
