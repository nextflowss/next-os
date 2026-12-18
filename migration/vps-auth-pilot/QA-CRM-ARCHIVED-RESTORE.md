# QA: localizar e restaurar clientes arquivados no CRM independente

Base exata: `d6652c23ed51060f9bd7c4c550baab9708b67949`. O CRM original
permitia arquivar e tinha comando de restauração nativo já disponível, mas
filtrava todos os arquivados antes de renderizar e não oferecia essa ação.

- A visão **Arquivados** é separada das métricas e da tabela operacional. Só
  aparece em sessão nativa com escopo de empresa confirmado e a permissão
  existente para restaurar Cliente. Mudança de empresa/perfil descarta a visão,
  sem persistir a consulta de arquivados no cache de sessão. Não são exibidos
  nem retidos CPF, contatos ou endereço nessa consulta.
- A confirmação usa a ação `restore` já auditada pelo PostgreSQL. Envia um
  único Cliente e a empresa explícita, mantém a referência da mesma intenção
  na janela aberta e só confirma um retorno auditado do mesmo Cliente/empresa
  desarquivado. O servidor ainda valida escopo, cargo e concessão preexistentes.
- Não altera CRUD padrão, Base44, esquema, nenhuma autorização/sessão de
  servidor, Drive, finanças, contratos, dados reais ou integrações. Não oferece
  exclusão física. O arquivamento original e sua forma de confirmação não foram
  alterados por este candidato.
- Reverter aceitação do patch e reconstruir a imagem desativa a UI nova;
  desfazer o código não desfaz uma restauração legítima já confirmada.

Os testes focados cobrem permissão da interface, escopo, dados mínimos da lista,
troca de empresa, retorno de auditoria e o transporte existente. O roteiro de
navegador usa registros descartáveis em PostgreSQL 16, nunca registros reais.
