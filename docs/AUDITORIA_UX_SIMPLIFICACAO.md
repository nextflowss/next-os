# Auditoria UX — simplificação do Next OS

## Objetivo

Reduzir poluição visual sem remover funcionalidades. A interface deve seguir três regras:

1. **Uma ação principal visível por contexto.**
2. **Ações secundárias e administrativas ficam em `•••`.**
3. **Busca fica visível; filtros avançados ficam recolhidos e mostram quantos estão ativos.**

## Diagnóstico quantitativo inicial

Contagem aproximada de botões e controles de filtro encontrados nas páginas principais antes da simplificação:

| Tela | Botões | Sinais de filtros | Prioridade |
| --- | ---: | ---: | --- |
| Financeiro | 22 | 6 | Muito alta |
| Trabalhos / Portfólio | 18 | 0 | Alta |
| Tarefas | 15 | 13 | Muito alta |
| Ciclos | 13 | 10 | Muito alta |
| Propostas | 14 | 0 | Média |
| Entregáveis | 11 | 7 | Muito alta |
| Contratos | 11 | 0 | Média |
| Projetos | 10 | 5 | Muito alta |
| Central IA | 9 | 0 | Baixa |
| Mensuração | 8 | 2 | Média |
| Catálogo | 8 | 3 | Alta |
| Clientes | 3 | 1 | Baixa |
| Registro IA | 3 | 1 | Baixa |
| Manual | 1 | 1 | Baixa |

A contagem é um indicador de densidade, não uma meta isolada. A redução deve preservar ações frequentes e esconder principalmente controles ocasionais.

## Padrão aprovado de ações

### Cabeçalho da página

Visível:
- botão principal de criação, quando houver;
- busca, quando for central para a tela.

Menu `•••`:
- atualizar;
- sincronizar;
- ver arquivados;
- importar;
- exportar;
- configurações ocasionais.

### Cards

Visível:
- informação de status;
- no máximo uma ação operacional recorrente, quando realmente necessária.

Menu `•••`:
- editar;
- abrir áreas relacionadas;
- Drive;
- gerar financeiro;
- arquivar;
- restaurar;
- excluir permanentemente.

Ações destrutivas ficam separadas no final do menu e usam destaque vermelho.

### Filtros

Visível:
- campo de busca.

Recolhido em **Filtros**:
- cliente;
- responsável;
- status;
- saúde;
- ciclo/projeto;
- arquivados;
- filtros de período/categoria secundários.

O controle exibe contador de filtros ativos e opção **Limpar filtros**.

## Ciclos

### Problemas encontrados
- quatro filtros + busca + alternância ativo/arquivado permanentemente expostos;
- editar, arquivar, restaurar e excluir apareciam como botões no card;
- fluxo de exclusão permanente podia entrar em estado parcial após apagar tarefas.

### Alterações
- busca continua visível;
- filtros avançados foram movidos para painel recolhível;
- ações administrativas foram movidas para `•••`;
- “Compartilhar portal” continua visível por ser ação operacional recorrente;
- exclusão continua exclusiva de Admin e exige prévia + texto `EXCLUIR`;
- purge foi endurecido para preparar referências preservadas antes das exclusões, apagar agenda antes das tarefas e transformar falhas de desvinculação histórica em avisos em vez de abortar o processo.

## Projetos

### Problemas encontrados
- filtros sempre abertos;
- quatro ações no rodapé de cada card;
- card era um `button` contendo outros botões, estrutura inválida e ruim para acessibilidade;
- não havia fluxo completo equivalente ao ciclo para arquivar/restaurar/excluir.

### Alterações
- busca visível + filtros recolhíveis;
- “Atualizar” no menu `•••`;
- ações do card migradas para `•••`;
- card convertido para estrutura sem botões aninhados;
- visualização Ativos/Arquivados;
- novo fluxo de ciclo de vida para projeto;
- Admin pode arquivar, restaurar e excluir permanentemente;
- exclusão exige `EXCLUIR`, apaga tarefas/entregáveis/agenda e preserva Financeiro e Drive.

## Tarefas

### Problemas encontrados
- ciclo, projeto, status e responsável expostos simultaneamente;
- filtro por entregável acrescentava mais um controle visual.

### Alterações
- busca permanece visível;
- filtros avançados ficam recolhidos;
- contador mostra quantos filtros estão ativos;
- “Limpar filtros” volta ao estado operacional padrão.

## Entregáveis

### Problemas encontrados
- busca, cliente, responsável e limpar filtros ocupavam uma barra inteira;
- em mobile a barra competia com Board/Calendário.

### Alterações
- busca visível;
- cliente/responsável/ciclo em painel recolhível;
- Board/Calendário continuam como troca de visão principal.

## Catálogo

### Problemas encontrados
- quatro ações no cabeçalho;
- busca + linha sempre expostas.

### Alterações
- “Novo Produto” permanece principal;
- atualizar, arquivados e sincronização foram agrupados em `•••`;
- linha do catálogo foi movida para filtros recolhíveis.

## Financeiro

### Problemas encontrados
- toolbar acumulava status, seleção, ações em lote e exportação;
- filtro do caixa permanentemente visível.

### Alterações
- filtros de movimento/status passaram para painel recolhível;
- exportar PDF foi movido para `•••`;
- ações em lote continuam visíveis somente quando o modo de seleção está ativo, porque são contextuais.

## Trabalhos / Portfólio

### Problemas encontrados
- sincronizar Instagram, adicionar colaboração, arquivados e novo case competiam no cabeçalho.

### Alterações
- “Novo case” permanece principal;
- sincronização, colaboração e arquivados ficam no menu `•••`.

## Telas mantidas com menor intervenção nesta etapa

- CRM: baixa densidade de controles.
- Central IA: os botões fazem parte do fluxo de conversa.
- Roteiros / Propostas: ações são contextuais ao workspace e exigem revisão separada para não prejudicar produtividade.
- Contratos: quantidade de botões é relevante, mas as ações têm estados jurídicos/financeiros distintos; deve ser simplificado em uma etapa específica após os fluxos de exclusão.
- Mensuração: já recebeu reorganização mobile recente; não misturar nova refatoração estrutural nesta auditoria.

## Regras de exclusão permanente

- somente Admin;
- confirmação explícita;
- prévia de dependências;
- dados financeiros e históricos não são apagados quando podem ser preservados;
- Drive não é apagado;
- falha parcial precisa ficar recuperável ou virar aviso não fatal quando o dado principal pode ser removido com segurança;
- auditoria deve ser registrada quando possível.

## Próximas melhorias recomendadas

1. Aplicar o mesmo `CompactActionsMenu` aos cards de Contratos.
2. Revisar ações por tarefa individual, especialmente WhatsApp, Agenda e Roteiros IA, para reduzir chips simultâneos sem esconder o próximo passo operacional.
3. Unificar filtros de relatórios financeiros no mesmo componente recolhível.
4. Revisar Portfólio/Instagram card a card, porque a biblioteca de mídia ainda possui alta densidade interna.
5. Criar teste visual mobile das páginas principais para impedir regressões de sobreposição e excesso de largura.
