# CRM nativo: marcador existente de possível duplicidade

Este candidato **não libera o CRM de escrita**. Introduz uma capacidade
delimitada para o booleano original duplicidade_sinalizada do cadastro já
existente, exibido como aviso de possível duplicidade. Não altera nome, notas,
contato, status, vinculação, permissões, Drive, portal, notificações ou dados
financeiros. Não é deduplicação, mesclagem, cadastro ou exclusão de cliente.
O campo observacoes não é elegível porque pode alimentar prompts de IA.

## Escopo e expectativas

- Omita crmDuplicateMarkerAuthorization para manter OFF. O parâmetro
  opcional fica somente no JSON settings existente, contém exatamente
  {companyId,identityId,profileId,profileDigest} e só é aceito em banco
  de migração, Google-only, sem primeiro acesso/ativação privada/sandbox/
  preview comercial. Os IDs canônicos devem ser reconciliados e autorizados
  nominalmente antes de provisionar. O digest é SHA-256 hex minúsculo de
  convert_to(p.payload::text,'UTF8') no PostgreSQL da revisão conferida;
  não derive de e-mail, nome ou subject. Nunca publique valores reais.
- Leitura e gravação revalidam os três IDs e o digest, sessão/versão de
  credencial, identidade/membership habilitados, perfil Admin ativo com
  módulo Clientes, empresa ativa read_ready, e flag CRM ampla OFF, na
  mesma transação, inclusive para retry. Ser dono da plataforma ou ter
  feito OAuth não basta. Revogar sessão, conta, vínculo ou perfil, ou
  mudar digest, fecha o acesso no próximo pedido; retirar a configuração
  revoga só o marcador sem modificar permissões da conta.
- Não usa nem distribui staff_client_grant ou crm_write_grant, não cria
  ACL, tabela, papel ou rotina SQL, não amplia o editor legado e não
  escreve em Base44.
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
comportamento da saída/retorno no navegador. O teste PG16 single-user prova a ACL de locking/UPDATE/recibos e o rollback
sem auditoria. A prova PG16 concorrente usa duas conexões TCP locais reais
no cluster descartável: uma revisão, um recibo, segundo cliente aguardando
o lock e SQLSTATE 40001, zero grants legados. O teste do app confirma escopo
nominal, revogação, isolamento e replay UUID em sessão sintética. Não houve
autenticação de produção nem escrita na VPS.
Não habilitar o CRM amplo:
ativação dependente de pasta do Drive, notificações quando aplicáveis,
revogação do portal ao arquivar e retry de novo cadastro são etapas separadas.
Para reverter, remover somente o parâmetro candidato/artefato e manter
toda alteração já auditada, sem apagar a projeção, clientes ou recibos.
