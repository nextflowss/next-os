// Conteudo orientativo: nao executa nem grava operacoes de negocio.
export const MANUAL_CATEGORIES = ["Comece por aqui", "Comercial", "Produção", "IA e conteúdo", "Administração", "Ajuda"];

export const MODULE_BY_PATH = {
  "/os": "visao_geral",
  "/os/hoje": "hoje",
  "/os/clientes": "clientes",
  "/os/propostas": "propostas_ia",
  "/os/contratos": "contratos",
  "/os/catalogo": "catalogo",
  "/os/projetos": "projetos",
  "/os/ciclos": "ciclos",
  "/os/tarefas": "tarefas",
  "/os/pecas": "pecas",
  "/os/roteiros": "roteiros_ia",
  "/os/mensuracao": "pecas",
  "/os/central-ia": ["central_ia_producao", "central_ia_comercial"],
  "/os/financeiro": "financeiro",
  "/os/financeiro/receber": "financeiro",
  "/os/financeiro/pagar": "financeiro",
  "/os/financeiro/relatorios": "financeiro",
  "/os/financeiro/caixa": "financeiro_caixa",
  "/os/financeiro/simulador": "financeiro",
  "/os/config": "configuracoes",
  "/os/config/usuarios": "usuarios",
};

export function canOpenManualRoute(to, canAccessModule) {
  if (!to || typeof canAccessModule !== "function") return false;
  const required = MODULE_BY_PATH[to];
  if (!required) return false; // Nunca transformar caminho desconhecido em atalho permitido.
  return (Array.isArray(required) ? required : [required]).some((module) => canAccessModule(module) === true);
}

export function normalizeManualText(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();
}

export const GUIDE_CONTEXT = {
  hoje: {
    when: "No começo do expediente ou quando houver pendências urgentes.",
    screen: "Tarefas, agenda, avisos operacionais e links para os registros.",
    after: "Você prioriza as próximas ações sem alterar automaticamente o estado delas.",
    example: "Abra a gravação atrasada e reagende somente após combinar um novo horário.",
  },
  "visao-geral": {
    when: "Ao revisar o desempenho e o andamento do mês.",
    screen: "Indicadores, gráficos, horas reais versus estimadas, itens que precisam de atenção e, para Admin, desempenho da equipe.",
    after: "O gestor consegue conferir carga real, tarefas concluídas, atrasos e índice de prazo por responsável sem transformar horas trabalhadas em pontuação.",
    example: "Selecione outubro e veja quem manteve maior índice de prazo; use horas reais apenas como contexto de carga e esforço.",
  },
  "primeiros-passos": {
    when: "Ao entrar no Next OS pela primeira vez ou iniciar um novo atendimento.",
    screen: "Hoje, Visão Geral e os grupos Comercial, Operação, Financeiro e Sistema.",
    after: "Cada fase fica vinculada ao cadastro, contrato, ciclo ou projeto adequado.",
    example: "Um cliente pede oito vídeos por mês: comece no CRM e siga até o ciclo e os entregáveis.",
  },
  clientes: {
    when: "Quando entrar um novo lead ou precisar atualizar dados de um cliente.",
    screen: "Lista do CRM, filtros, busca, status e cadastro.",
    after: "O cliente pode ser associado a proposta, contrato e demais registros autorizados.",
    example: "Cadastre a loja pelo nome, contato e documentos antes de montar o contrato.",
  },
  propostas: {
    when: "Quando precisar montar ou revisar um orçamento comercial.",
    screen: "Chat de Propostas IA, histórico, editor da proposta e PDF.",
    after: "O PDF fica pronto para revisão e envio; isso não cria contrato automaticamente.",
    example: "Peça uma proposta de quatro Reels e revise escopo, prazos e preço antes do PDF.",
  },
  contratos: {
    when: "Após alinhar o escopo comercial com o cliente.",
    screen: "Lista de contratos, edição, ativação, cobranças e documentos disponíveis por permissão.",
    after: "Salvar, ativar, atualizar cobranças e emitir documento são ações distintas. Alterações financeiras do contrato atualizam automaticamente o saldo em aberto.",
    example: "Salve o contrato, revise o PDF e ative quando for o momento. Depois, qualquer mudança financeira do contrato atualiza somente o saldo que ainda está em aberto.",
  },
  cobrancas: {
    when: "Ao registrar valores previstos e acompanhar a cobrança do cliente.",
    screen: "Contas a receber, busca por cliente, filtro de status e baixa.",
    after: "A baixa confirmada atualiza a conta e os registros financeiros relacionados.",
    example: "Encontre a parcela pelo nome ou CPF/CNPJ e registre apenas o valor que foi recebido.",
  },
  projetos: {
    when: "Para trabalhos com início e fim, fora da recorrência mensal.",
    screen: "Lista de projetos, responsáveis, tarefas, entregáveis e pastas vinculadas.",
    after: "O trabalho é acompanhado como projeto, sem forçar um ciclo mensal.",
    example: "Cadastre um site institucional e acompanhe as etapas até a entrega final.",
  },
  ciclos: {
    when: "No início da competência de um contrato recorrente.",
    screen: "Ciclos por mês, saúde operacional, responsáveis e botão Iniciar ciclo quando faltam tarefas.",
    after: "O ciclo organiza tarefas e entregáveis vinculados ao período.",
    example: "No ciclo de outubro, confira prazo e responsáveis antes de clicar Iniciar ciclo.",
  },
  tarefas: {
    when: "Para saber o que produzir, por quem, até quando e quanto tempo o trabalho realmente consumiu.",
    screen: "Lista ou Agenda de tarefas, responsáveis, status, prazos, estimativa em horas e painel de Tempo trabalhado.",
    after: "Cada apontamento guarda data, início, fim, duração calculada pelo servidor e usuário. O avanço da tarefa continua independente do registro de horas.",
    example: "Defina 2,5 horas de estimativa e, ao trabalhar, registre 09:00–10:30. O Dashboard compara 1h30 realizado com a estimativa sem alterar o status da tarefa.",
  },
  pecas: {
    when: "Quando começar a produção, revisão, aprovação ou publicação.",
    screen: "Board, Calendário, filtro mensal, edição, envio de arquivo e status.",
    after: "Aprovação não significa publicação; a publicação precisa ser confirmada.",
    example: "Selecione outubro e veja apenas os publicados de outubro antes de planejar novembro.",
  },
  roteiros: {
    when: "Para preparar roteiros, pedir ajustes e consultar versões anteriores.",
    screen: "Chat, histórico, geração e ações disponíveis para roteiros.",
    after: "A versão revisada pode seguir pelo fluxo de aprovação e produção.",
    example: "Gere os roteiros do período, revise os ganchos e mantenha os vínculos com o ciclo.",
  },
  "central-ia": {
    when: "Para consultar indicadores, receber orientações ou solicitar ações permitidas.",
    screen: "Chat e histórico com relatórios e confirmações quando exigidas.",
    after: "Consultas retornam respostas; baixas financeiras e séries recorrentes exigem confirmação humana antes da execução.",
    example: "Você pode pedir: repita esta tarefa toda segunda até dezembro. Confira o período e toque em Confirmar recorrência.",
  },
  financeiro: {
    when: "Para controlar contas a pagar, recebimentos e saúde financeira.",
    screen: "Contas a receber e pagar, filtros, baixa parcial, comprovantes e relatórios permitidos.",
    after: "Pagamentos confirmados compõem a movimentação; registros não são quitados por simples agendamento.",
    example: "Dê baixa parcial de uma mensalidade e confira o saldo restante.",
  },
  "caixa": {
    when: "Para verificar entradas e saídas já realizadas.",
    screen: "Caixa por dia, gráficos e histórico de movimentação.",
    after: "A visualização reflete movimentações efetivas disponíveis para o perfil.",
    example: "Compare entradas e saídas do período sem confundir saldo realizado com contas previstas.",
  },
  simulador: {
    when: "Para calcular a divisão de uma receita antes do lançamento.",
    screen: "Percentuais, participantes, reserva e impostos no Simulador.",
    after: "Somente simulações válidas podem seguir para as ações disponíveis.",
    example: "Confira se a soma dos percentuais corresponde a 100% antes de gravar.",
  },
  drive: {
    when: "Para localizar roteiros, selecionados e arquivos finais.",
    screen: "Pastas vinculadas em Ciclos, Projetos e Entregáveis.",
    after: "Arquivos e links ficam relacionados ao trabalho correto após confirmação.",
    example: "Abra o ciclo correto e envie o vídeo final à pasta de entregáveis.",
  },
  portal: {
    when: "Quando o cliente precisar visualizar ou aprovar materiais.",
    screen: "Portal externo por link e PIN, roteiros, entregáveis, contrato, agenda e financeiro.",
    after: "As aprovações confirmadas retornam ao fluxo interno.",
    example: "Envie o link do portal e o PIN; peça ao cliente para revisar o vídeo disponível.",
  },
  mensuracao: {
    when: "Ao analisar resultados de conteúdo e preparar o próximo ciclo.",
    screen: "Mensuração com seleção de cliente, período e dados disponíveis.",
    after: "A equipe usa os resultados para orientar novas decisões de conteúdo.",
    example: "Compare o resultado dos Reels de outubro antes de planejar novembro.",
  },
  usuarios: {
    when: "Para conceder, suspender ou rever o acesso da equipe.",
    screen: "Usuários, perfis, papel, módulos e status.",
    after: "As permissões efetivas continuam limitadas pelo papel e pelo plano.",
    example: "Conceda ao responsável de produção somente os módulos compatíveis com o trabalho.",
  },
  problemas: {
    when: "Quando uma página, acesso, integração ou documento apresentar falha.",
    screen: "Mensagens de erro, atualização de consulta e configurações relacionadas.",
    after: "Se o problema continuar, reúna tela, horário, ação e mensagem para o suporte.",
    example: "Se uma tarefa não aparecer, confira cliente, mês e filtros antes de repetir a criação.",
  },
};

export const MANUAL_FAQ = [
  {
    id: "contrato-ativacao",
    question: "Salvar um contrato gera cobranças automaticamente?",
    answer: "Ao criar o contrato, a ativação prepara as cobranças previstas. Depois disso, mudanças de valor, vencimento ou condição de pagamento preservam os recebimentos já feitos e substituem apenas o saldo em aberto. Use Atualizar cobranças para revisar o cronograma quando necessário.",
    guideId: "contratos",
  },
  {
    id: "horas-reais",
    question: "Como registro horas reais em uma tarefa?",
    answer: "Abra a tarefa e use Tempo trabalhado. Informe data, início, fim e, se quiser, uma observação. A duração é calculada no servidor. Produção vê e altera apenas os próprios apontamentos; o administrador pode acompanhar a equipe no Dashboard.",
    guideId: "tarefas",
  },
  {
    id: "desempenho-equipe",
    question: "Como é calculado o desempenho da equipe?",
    answer: "Na Visão Geral, apenas o Admin vê o ranking. A posição usa o índice de prazo: tarefas concluídas no prazo dividido pelos prazos avaliados, incluindo conclusões atrasadas e tarefas ainda abertas com prazo vencido. Horas reais não aumentam a posição. Empates consideram menos atrasos abertos e depois maior volume concluído. Com menos de 3 prazos avaliados, o Next mostra Amostra baixa.",
    guideId: "visao-geral",
  },
  {
    id: "entregaveis-geracao",
    question: "Por que os entregáveis ainda não apareceram?",
    answer: "Verifique se as tarefas do ciclo foram iniciadas. Em geral, os entregáveis previstos são criados quando a tarefa de edição entra em andamento; também pode haver criação manual por usuário autorizado.",
    guideId: "tarefas",
  },
  {
    id: "publicacao",
    question: "Aprovar um vídeo significa que ele foi publicado?",
    answer: "Não. A aprovação libera a próxima etapa. O status Publicado exige a confirmação da publicação real; Prazo operacional e Publicação prevista são datas distintas.",
    guideId: "pecas",
  },
  {
    id: "portal",
    question: "O cliente precisa entrar na área interna do Next OS?",
    answer: "Não. O Portal do Cliente é acessado por um link externo com PIN. Valores financeiros permanecem ocultos até serem revelados na própria seção.",
    guideId: "portal",
  },
  {
    id: "permissoes",
    question: "Por que um módulo não aparece para mim?",
    answer: "O acesso depende do plano, do papel e dos módulos habilitados. Ativar um módulo não ultrapassa os limites do papel ou do plano da empresa.",
    guideId: "usuarios",
  },
  {
    id: "historico",
    question: "Se eu voltar ao chat de IA, perco a conversa?",
    answer: "Use o histórico para recuperar a conversa. O sistema reaproveita dados recentes quando disponíveis; em caso de sincronização pendente, confirme o salvamento antes de sair.",
    guideId: "roteiros",
  },
  {
    id: "financeiro",
    question: "Baixa parcial quita a conta?",
    answer: "Não. A baixa parcial registra o valor confirmado e mantém o saldo restante em aberto. A quitação só ocorre com o pagamento total confirmado.",
    guideId: "financeiro",
  },
];

export function filterManualGuides(guides, query = "", category = "Todos") {
  const terms = normalizeManualText(query).split(" ").filter(Boolean);
  const matches = guides.filter((guide) => {
    if (category !== "Todos" && guide.category !== category) return false;
    if (!terms.length) return true;
    const metadata = GUIDE_CONTEXT[guide.id] || {};
    const searchable = normalizeManualText([
      guide.title, guide.summary, guide.category,
      ...(guide.steps || []), ...(guide.checks || []),
      ...(guide.keywords || []), metadata.when, metadata.screen, metadata.example,
    ].join(" "));
    return terms.every((term) => searchable.includes(term));
  });
  if (!terms.length) return matches;
  const normalizedQuery = normalizeManualText(query);
  return [...matches].sort((a, b) => {
    const rank = (guide) => {
      const title = normalizeManualText(guide.title);
      if (title.startsWith(normalizedQuery)) return 0;
      if (title.includes(normalizedQuery)) return 1;
      if (normalizeManualText(guide.summary).includes(normalizedQuery)) return 2;
      return 3;
    };
    return rank(a) - rank(b);
  });
}
