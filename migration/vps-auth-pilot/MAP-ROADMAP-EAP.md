# Next OS independente: mapa, roadmap e EAP de publicação

Referência funcional: `ba78ca7` ([CI nativo](https://github.com/nextflowss/next-os/actions/runs/49450280039)). A validação isolada não equivale a uso real ou produção. O domínio definitivo continua sendo `nextflowss.com`; nenhum subdomínio é requisito para a migração.

| MAP / pacote da EAP | Evidência confirmada | Critério de fechamento |
|---|---|---|
| 1. Interface e financeiro | React original compila sem SDK Base44. Chromium e PostgreSQL aprovaram baixa individual, baixa em lote e estorno com histórico. | Cobertura dos demais módulos, comportamento desktop/mobile/PWA e permissões Start/Business em homologação. |
| 2. Recorrências e agendador | Gates de operação e criação de tarefas com limites no backend. Este checkpoint impede que recorrência vinculada gere tarefas fora da vigência, mesmo quando o status do contrato continua ativo. | Ligar a manutenção original inteira ao scheduler persistente, com auditoria, retentativas e outbox. Não ativar o worker parcial. |
| 3. Dados, contratos e portal | Restauração anterior de cópia parcial separada do runtime; piloto de portal com dados fictícios. | Provar delta, identidades e permissões, anexos e recibos/aceites; reconciliar IDs, totais e vínculos no banco de destino isolado. Não importar senhas não exportáveis. |
| 4. Identidade e integrações | E-mail/senha funciona em prévia. Google, Microsoft e Apple têm fluxo no código e testes sintéticos. | Verificar contas reais e vínculo por identidade federada previamente autorizada, preservando os callbacks definitivos. Reconciliar raízes Drive e calendário; validar WhatsApp, Meta, OpenAI e push sem efeitos de teste sobre dados reais. |
| 5. Infraestrutura e publicação | VPS contém prévia isolada. Nenhuma virada de DNS comprovada. | Comprovar paridade, HTTPS no hostname original e rotas institucionais, /next-os, /entrar, /os, /portal e /acompanhar. Documentar backup com restauração, DNS/e-mail preservados, monitoramento, rollback e verificação depois da virada. |

**Roadmap e dependências:** 1 e 2 avançam com dados fictícios em paralelo; 3 e 4 fecham antes do aceite integral; 5 só publica depois dos aceites anteriores. Estado atual: **não publicar produção**. Não calcular percentual sem cobertura verificável.

**Política do pacote 2:** tarefas sem contrato preservam as regras existentes; as vinculadas exigem início contratual válido e, quando há fim, toda a janela solicitada dentro da vigência. A validação rejeita a operação inteira, sem gravar tarefa ou confirmação parcial. Os testes cobrem contrato pausado, início/fim fora da janela, data inválida e vencimento no último dia do contrato. Validação executada: 77/77 testes nativos e smoke separado em PostgreSQL 16.16 sob resolução controlada de `nextflowss.com`. Nenhuma rotina foi ativada em produção.
