# Financeiro: revisão de liberação nominal (somente QA)

## Estado confirmado no código de partida

| Operação | Backend nativo atual | Guarda de publicação | Limite atual |
| --- | --- | --- | --- |
| Baixa individual | Adapta regras do livro-caixa original; atualiza a origem e grava movimento, confirmação e trilha na mesma transação; retry vincula comando, ator e intenção | `operational_finance_gate.settlement_ready`, empresa e permissão existente de atualização | O mesmo bit é exigido por baixa, estorno e lote. Não seleciona intenção, conta ou ator nominal. |
| Estorno | Valida movimento individual e origem, cria a contrapartida auditada e recalcula a origem; índice impede segundo estorno ativo do mesmo movimento | Mesmo gate e permissão | Quitação histórica sem movimento individual não deve ser estornada automaticamente. |
| Baixa em lote | Distribuição determinística, verifica saldos e operações individuais no mesmo PostgreSQL, com confirmação do lote e rollback conjunto | Mesmo gate, permissão de atualização e nova verificação na baixa de cada linha | A mesma habilitação permite lote e operações individuais; o retry não deve reaproveitar um lote incompleto importado. |

## Novo componente isolado

`native-finance-release.mjs` cria a barreira adicional para uma intenção exata, sem ler banco ou expor dados. As três operações são independentes. A autorização vincula empresa, identidade, perfil ativo (digest do conteúdo), ação e digest com referência, data, meios, valores, origens ou movimento a estornar. No lote, a lista de contas é canônica, mas a ordem dos meios é significativa. Vigência explícita, máximo de 30 minutos. Identificadores de QA, não sessões de usuários ou links públicos.

**Simulação ligada somente ao construtor isolado de QA (`financeReleaseQaMode`).** Não existe opção correspondente no runtime de produção. O hook exige PostgreSQL 16, o banco temporário `nextos_finance_release_qa`, a role QA não privilegiada, transação somente leitura e gate fechado. Por padrão encerra com erro de dry-run antes dos adaptadores. A fase interna `transactional_fixture` usa uma role QA separada, expõe os adaptadores apenas a intenções nomeadas numa conexão de teste PG16 gravável e exige o próprio gate da fixture. Não aceita essa fase em configurações públicas. Usa o escopo já revalidado sob a trava de sessão e não aceita configurações enviadas pelo navegador. Nenhuma autorização de pagamento ou ajuste de gate foi incluída. Reutilizar os recibos transacionais e a proteção de retry existentes em eventual liberação independente, preservando toda a autorização original e a trava geral. Não registrar valores ou dados da intenção no log de revisão.

## Evidência QA

6/6 testes dirigidos na árvore exata de e68476fc. Os dois cenários integrados também passaram em PostgreSQL 16.16 local descartável, com banco e role dedicados e a identidade real da conexão conferida no caso nominal. Nos casos simulados de identidade DB errada o retorno é recusado. Antes/depois iguais para registros, caixa, comandos, lote e gate. Nenhuma instrução de escrita foi encaminhada pelo serviço. Não é homologação de gravação nem de produção.

## Próximo gate

Fixture sintética primeiro em PostgreSQL 16 segregado: a ausência de autorização, outro tenant, ator, perfil, operação ou linha deve resultar em zero gravações da origem, movimento, trilha e lote; confirmar baixa, estorno, lote, concorrência, revogação e restauração. Antes de autorizar uso com dados reais, reconciliar históricos sem detalhe individual, preparar backup restaurável e validar a versão instalada. O componente atual não autoriza recorrência, baixa manual de dados históricos importados, alterações de pagamento real ou cobrança externa.

## Prova transacional agrupada (QA)

Casos sintéticos no construtor isolado, sobre f4ccc44: baixa mantém conta alheia intacta; outra empresa, identidade e conta são recusadas; estorno exige sua própria autorização e aponta somente para o movimento aprovado. Lote de duas contas e duas formas de pagamento gera somente os dois movimentos e um recibo de lote; erro de auditoria reverte o grupo integralmente. Reenvio do mesmo comando não duplica movimentos. O modo read-only continua padrão. Nada conectado a provedores ou aplicado na VPS.
