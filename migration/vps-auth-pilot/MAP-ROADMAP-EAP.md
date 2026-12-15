# Next OS independente: mapa, roadmap e EAP de publicação

Referência funcional: `ba78ca7` ([CI nativo](https://github.com/nextflowss/next-os/actions/runs/49450280039)). A validação isolada não equivale a uso real ou produção. O domínio definitivo continua sendo `nextflowss.com`; nenhum subdomínio é requisito para a migração.

| MAP / pacote da EAP | Evidência confirmada | Critério de fechamento |
|---|---|---|
| 1. Interface e financeiro | React original compila sem SDK Base44. Chromium e PostgreSQL aprovaram baixa individual, baixa em lote e estorno com histórico. | Cobertura dos demais módulos, comportamento desktop/mobile/PWA e permissões Start/Business em homologação. |
| 2. Recorrências e agendador | Gates de operação e criação de tarefas com limites no backend. Este checkpoint impede que recorrência vinculada gere tarefas fora da vigência, mesmo quando o status do contrato continua ativo. | O adaptador de manutenção original já passou no PostgreSQL isolado; os pedidos de Drive são registrados, não executados. Homologar conciliação, envio da fila e execução supervisionada antes de habilitar o worker. |
| 3. Dados, contratos e portal | Restauração anterior de cópia parcial separada do runtime; piloto de portal com dados fictícios. | Provar delta, identidades e permissões, anexos e recibos/aceites; reconciliar IDs, totais e vínculos no banco de destino isolado. Não importar senhas não exportáveis. |
| 4. Identidade e integrações | E-mail/senha funciona em prévia. Google, Microsoft e Apple têm fluxo no código e testes sintéticos. | Verificar contas reais e vínculo por identidade federada previamente autorizada, preservando os callbacks definitivos. Reconciliar raízes Drive e calendário; validar WhatsApp, Meta, OpenAI e push sem efeitos de teste sobre dados reais. |
| 5. Infraestrutura e publicação | VPS contém prévia isolada. Nenhuma virada de DNS comprovada. | Comprovar paridade, HTTPS no hostname original e rotas institucionais, /next-os, /entrar, /os, /portal e /acompanhar. Documentar backup com restauração, DNS/e-mail preservados, monitoramento, rollback e verificação depois da virada. |

**Roadmap e dependências:** 1 e 2 avançam com dados fictícios em paralelo; 3 e 4 fecham antes do aceite integral; 5 só publica depois dos aceites anteriores. Estado atual: **não publicar produção**. Não calcular percentual sem cobertura verificável.

**Política do pacote 2:** tarefas sem contrato preservam as regras existentes; as vinculadas exigem início contratual válido e, quando há fim, toda a janela solicitada dentro da vigência. A validação rejeita a operação inteira, sem gravar tarefa ou confirmação parcial. Os testes cobrem contrato pausado, início/fim fora da janela, data inválida e vencimento no último dia do contrato. Validação executada: 77/77 testes nativos e smoke separado em PostgreSQL 16.16 sob resolução controlada de `nextflowss.com`. Nenhuma rotina foi ativada em produção.


**Pacote 3, compatibilidade de origem:** Cliente e Catalogo podem vir sem a chave `arquivado` nos registros legados. O importador preserva o JSON exato; ausência equivale a não arquivado apenas para essas duas entidades, conforme as listagens originais. `true` continua arquivado. Campo presente com tipo inválido não é aceito; as exigências das demais entidades não mudaram. Em uma base candidata descartável, aplicar o esquema atualizado desde a criação; não reaplicar o bootstrap contra a produção nem alterar o banco ativo para contornar o check antigo.

**Entregáveis:** o Chromium sobre PostgreSQL 16.16 mostrou um entregável de ciclo no mobile e um avulso no desktop, ambos após recarregar, na interface original e com dados fictícios. A cópia histórica também contém peças de ciclo, de projeto e peças avulsas arquivadas. Isso não valida anexos reais, acesso no portal nem upload.

**Cópia parcial (verificação offline):** conferência de integridade dos objetos cifrados, reconciliação de registros, mídias de portfólio e vínculos selecionados, sem destino ausente ou divergência de empresa nessas relações. Comprovantes não estão confirmados pela cópia. A verificação não comprova dados novos após a exportação, credenciais, anexos do Drive, nem importação canônica real ou deploy. Não avançar o domínio antes dos gates dos pacotes 3 a 5.


**Checkpoint 25deb03:** fila de pastas v8 do Drive testada com HTTP simulado e PostgreSQL real isolado; reserva durável de IDs, recuperação de resposta perdida e ACLs controladas. Consultas da interface original de CRM, contratos, projetos, tarefas e agenda aprovadas no Chromium após recarga. Diretório de responsáveis e leitura de evidências de roteiros usam permissões originais. Isso não equivale à homologação integral de criação/edição/arquivamento, agenda externa, anexos ou portal.

**Execução permanente (candidato):** serviços/timers systemd e papéis separados preparados; ativação, configuração OAuth real e validação supervisionada na VPS ainda pendentes. Gate fechado por padrão. A reconciliação integral dos dados reais e o domínio permanecem NO-GO até evidências de produção.

**Checkpoint 75ef916 (Calendar):** [GitHub Actions 49538501244](https://github.com/nextflowss/next-os/actions/runs/49538501244) aprovado. A execução isolada na Hostinger com PostgreSQL 16.16 aprovou os comandos da Agenda, a fila Calendar e os limites de papéis, sem conta externa real. Para os serviços do host, o candidato usa um socket Unix dedicado, sem publicar o PostgreSQL. Um contêiner descartável na própria VPS comprovou acesso pelo grupo previsto, rejeição de usuário local sem o grupo, rejeição de senha errada e nenhuma porta publicada. A prova do transporte não ativa os timers nem comprova login ou OAuth reais.

**Próximos aceites:** instalar e verificar os três serviços no destino privado após restauração canônica e reconciliação; homologar operações de CRM, contratos, projetos, tarefas e portal pelas telas originais; validar integrações externas, logins e anexos autorizados. Publicação: NO-GO.
