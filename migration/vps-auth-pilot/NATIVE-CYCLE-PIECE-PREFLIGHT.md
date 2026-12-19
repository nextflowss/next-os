# Entregável de ciclo: prova anterior à primeira escrita

**Base:** árvore publicada b87fb0e7 (2e65b9a). Este recorte não altera UI nativa,
endpoint, banco, permissões, flags ou implantação. Ferramenta somente leitura
para o responsável avaliar prontidão, sem adicionar rota/utilitário público.

## Por que não liberar edição só de texto por padrão

`AtualizarPeca` grava auditoria e executa o recálculo manual da peça e do ciclo.
O texto não entra nos dois hashes, mas o recálculo ainda pode corrigir deriva,
trocar saúde, status e percentual e lançar custo interno. A tela de ciclos
pede **grafo inteiro** via `useNextOS` / `recalculateCycleGraph`: atualiza as
peças antes de calcular o ciclo. A prévia publicada não simula gravação nem
substitui esse comando. A rotina diária tem outra regra de denominador e
não grava o hash do recálculo manual. O hash manual inclui a data UTC; comparar
percentual ou reaproveitar ontem não autoriza omitir a sincronização hoje.

No Base44, `applyPiece` pode lançar custo de projeto; por isso rejeitamos
parentalidade dupla. `applyCycle` busca ou cria custo se a situação efetiva
é `concluido`, inclusive quando julga a alteração idempotente. Não basta
bloquear alteração no status: override já concluído ainda chega à camada
financeira. Não dispare um gasto a partir de um editor restrito a texto.

Existe defer explícito original para sincronização proveniente de roteiro
confirmado e para vínculo de PDF. Esses comandos têm outra origem e regras
de preenchimento/versão; copiá-los para justificar ignorar a sincronização
do editor comum não preserva paridade. Nenhum deles foi habilitado.

## Usar apenas no processo autorizado de leitura

```js
const { rows: [row] } = await db.query(cyclePieceEvidenceSql, [company, cycleId]);
const counts = evaluateCyclePieceEvidence({ company, cycleId, row, now: new Date() });
```

Use o mesmo fuso do worker ao reproduzir prazos, além da data UTC usada pelo
hash. Para cada ciclo reconciliado, imprima só `counts` ou o somatório.
**Não registrar ou copiar `row`** (dados operacionais e eventuais links).
Validar `operational_company.read_ready` sem alterá-lo; apenas um `SELECT`,
sem novas permissões. A consulta não é prova de permissões dos usuários nem
da existência/ACL do arquivo. Inclui ciclos com nenhum entregável, separados de
empresa/ciclo não comprovado. `total` inclui todo o grafo, não só pendências
no filtro da tela; diferenciar os dois números ao comunicar.

Os critérios excluem ciclos terminais mesmo quando override esconde a mudança,
validam o conjunto completo de tarefas de duas maneiras e a coincidência
do hash, status sugerido/efetivo, contagens e saúde com o caminho original.
Um registro que passa só é **candidato**; essa leitura não cria uma
autorização, não fixa o estado e não prova que uma escrita posterior é segura.

## Critério GO para a próxima mudança

1. Se houver candidatos reais: ligar edição de tema/legenda a um handler
   transacional nominal, não reaproveitar o modal completo. Na mesma transação
   que valida sessão/política, responsabilidade exata e vínculos canônicos
   cliente/contrato, revalidar as duas consultas do grafo, a prova inteira e
   a revisão; se algo divergir, nenhum write. Usar serializável com
   transações concorrentes coordenadas entre todos os escritores ou protocolo
   explícito de locks do grafo (tarefas novas também importam); lock só da
   peça não previne mudanças no conjunto. Registrar revisão e recibo auditável,
   sem expor os textos, e manter retry idempotente. Gate de escrita padrão
   desativado. Homologar por recarga no perfil responsável.
2. Se não houver candidatos reais: não criar um botão inoperante. Implementar
   primeiro o comando legítimo de reconciliação de **um ciclo nominal** e do
   seu grafo, gate desativado. Começar pelo domínio não-terminal, não misturar
   execução agendada, e recusar tudo que implicaria aprovação/publicação
   humana, vínculo ambíguo ou custo. Aplique os efeitos de peça e ciclo
   previstos pelo algoritmo ou recuse integralmente; não forçar só progresso.
   Esse comando deverá persistir hashes e revisões das linhas alteradas com
   recibo/auditoria atômicos. Depois dos testes e autorização operacional,
   repetir a prova aqui e só então liberar a edição restrita. A via completa
   em ciclo terminal exige reconciliação financeira separada pelo identificador
   de custo original e política nominal; não faz parte deste recorte.

### Agregado dos 13 ciclos nominais na VPS

Execute isto **na VPS**, a partir do checkout QA temporário, com o cliente
psql já conectado pela configuração segura existente (role de leitura
autorizada, sem inserir senha na linha ou no chat). O Node deve ser 24+.
Apenas o resultado final sanitizado pode sair da VPS. O filtro de contagem
exige exatamente 13 ciclos totais na empresa; os arquivados são contados
separadamente e seu grafo não é lido. Não altere a contagem para passar sem conferir o escopo. 14 significa "14 ou mais".
Não use tee, trace de shell ou logs que capturem a etapa intermediária.

```bash
set -euo pipefail
: "${NEXTOS_TENANT_ID:?Empresa nominal reconciliada}"
runner=migration/vps-auth-pilot/run-cycle-piece-metadata-preflight.mjs
TZ=UTC node "$runner" sql |
  psql -X -qAt --set=ON_ERROR_STOP=1 --set=company="$NEXTOS_TENANT_ID" |
  TZ=UTC node "$runner" summarize
```

O psql faz um único SELECT dentro de BEGIN READ ONLY, com timeout e sem
gravar nada. Usa a configuração de conexão já selecionada (`PGSERVICE`
protegido, socket autorizado ou equivalente). IDs, textos, links e linhas
do banco transitam apenas no pipe privado local. Nada é salvo em disco pelo
runner; a saída final só tem contagens e códigos fixos. Ferramenta de QA,
não um binário ou rota a instalar no runtime.

### Projeção do recálculo dentro da janela atual

Para medir candidatos sem alterar o banco, use o mesmo pipeline acima com
`plan-sql` e `plan-summarize`. O relatório aplica o plano original apenas em
memória, checa a janela do ciclo e do contrato, e reavalia a saúde e os hashes
do grafo resultante. A leitura reproduz a regra oficial de cliente legado
sem campo de arquivamento; um valor explicitamente nulo não é tratado como
campo ausente. Só contagens e motivos fixos aparecem na saída. Um gate ativo
na cópia consultada não comprova identidade nem concede autorização.

**VPS, 19/12/2026:** dos 13 ciclos e 74 peças conferidos, nenhuma peça estava
pronta para edição. Sete ciclos terminais abrangiam 46 peças; os seis demais
tinham 28 peças e recálculo pendente. Dois ciclos estavam na janela atual
com gate ativo: a projeção do plano, sem persistir nada, deixou sete peças
elegíveis para o próximo ensaio. As outras 11 janelas não estavam vigentes.
Isso não aprova alteração em produção, não é paridade de Entregáveis e não
autoriza reabrir ciclos encerrados ou criar lançamentos financeiros.

### Candidata de edição restrita

O editor de título/legenda aceita uma peça mensal apenas sob uma concessão
`piece.cycle_metadata` assinada para a empresa, o administrador, o perfil,
o ciclo e a peça exatos. A operação exige também o gate do recálculo já
existente e sua função oficial de bloqueio. Sob o bloqueio da empresa e do
grafo, revisa a janela e o contrato atuais, verifica os dois fluxos de tarefas
e recusa qualquer deriva. Nunca executa recálculo financeiro, altera
aprovações nem assume vínculo. O recálculo é uma ação separada e a edição
fica vedada se não estiver coerente no momento da gravação. Dados pessoais
e textos não entram no recibo. Não existe autorização por flag.

`VITE_NEXTOS_CYCLE_PIECE_METADATA_PREVIEW=true` só expõe o editor no build de
homologação e não é necessário no build normal. Nenhuma migração nova de
produção está implícita. Exige PostgreSQL isolado com a função de autorização
real, fluxo Chromium dedicado, canário no Traefik e concessão nominal antes
de ativar. Reverter desliga a flag e a autorização, sem apagar recibos.
