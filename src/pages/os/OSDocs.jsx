import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  BookOpenCheck,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  FileSignature,
  Film,
  FolderOpen,
  ListChecks,
  Search,
  Settings,
  Sparkles,
  Users,
  WalletCards,
} from "lucide-react";

export const PRODUCTION_SHORTCUTS = [
  { label: "Tarefas", to: "/os/tarefas", description: "Executar e acompanhar o trabalho operacional." },
  { label: "Ciclos", to: "/os/ciclos", description: "Planejar e acompanhar cada competência mensal." },
  { label: "Entregáveis", to: "/os/pecas", description: "Board de produção, aprovação e calendário editorial." },
  { label: "Roteiros IA", to: "/os/roteiros", description: "Criar, revisar e recuperar roteiros com IA." },
];

const QUICK_START = [
  { number: "01", title: "CRM", text: "Cadastre e acompanhe leads e clientes sem responsável operacional individual.", to: "/os/clientes" },
  { number: "02", title: "Proposta", text: "Use o Assistente IA para montar a proposta e exportar o PDF comercial.", to: "/os/propostas" },
  { number: "03", title: "Contrato", text: "Formalize escopo e condições, gere e versione o PDF do contrato.", to: "/os/contratos" },
  { number: "04", title: "Cobrança", text: "Gere manualmente as cobranças previstas no contrato e acompanhe recebimentos.", to: "/os/financeiro" },
  { number: "05", title: "Ciclo", text: "No primeiro mês, defina a referência operacional. Depois, contratos recorrentes ativos recebem o ciclo mensal automaticamente.", to: "/os/ciclos" },
  { number: "06", title: "Tarefas", text: "Gere e acompanhe o checklist operacional do ciclo até o início da edição.", to: "/os/tarefas" },
  { number: "07", title: "Entregáveis", text: "Ao iniciar a edição, os entregáveis previstos são abertos para produção, aprovação e publicação.", to: "/os/pecas" },
];

export const OPERATION_GUIDES = [
  {
    id: "primeiros-passos",
    category: "Comece por aqui",
    icon: BookOpenCheck,
    title: "Primeiros passos no Next OS",
    summary: "Entenda a ordem recomendada para operar o sistema sem criar dados soltos.",
    steps: [
      "Use Hoje para saber o que precisa de atenção agora e Visão Geral para enxergar a saúde da operação.",
      "Cadastre clientes antes de criar contratos, ciclos ou entregáveis.",
      "Use o contrato como origem comercial e o ciclo mensal como origem da operação recorrente.",
      "Trabalhe a execução em Tarefas e acompanhe os resultados em Entregáveis.",
      "Planeje a publicação no Calendário Editorial e confirme a publicação somente quando ela realmente acontecer.",
    ],
    checks: ["Evite registros sem cliente/ciclo.", "Defina responsáveis antes de iniciar a execução."],
    to: "/os/hoje",
    action: "Abrir Hoje",
  },
  {
    id: "clientes",
    category: "Comercial",
    icon: Users,
    title: "Cadastrar e manter clientes",
    summary: "Crie o cadastro-base usado por contratos, ciclos, entregáveis, financeiro e Drive.",
    steps: [
      "Abra Clientes e Leads e clique para criar um novo cliente.",
      "Preencha os dados de identificação, contato e endereço disponíveis para o tipo de pessoa.",
      "O cadastro comercial não exige responsável individual: a equipe Comercial coordena Lead → Proposta → Fechamento → Contrato.",
      "Salve o cadastro e revise o status antes de seguir para contrato.",
      "Quando necessário, use a estrutura de Drive vinculada ao cliente em vez de criar pastas manuais paralelas.",
    ],
    checks: ["Nome do cliente correto.", "CPF/CNPJ e endereço completos quando forem usados em contrato."],
    to: "/os/clientes",
    action: "Ir para Clientes",
  },
  {
    id: "contratos",
    category: "Comercial",
    icon: FileSignature,
    title: "Criar, revisar e emitir contrato",
    summary: "Formalize o acordo comercial e gere um PDF versionado antes de iniciar a recorrência.",
    steps: [
      "Abra Contratos e crie um contrato vinculado ao cliente e ao produto correto.",
      "Informe vigência, natureza do valor, forma/condições de pagamento e regras de renovação.",
      "Preencha as regras de portfólio e propriedade intelectual aplicáveis ao acordo.",
      "Use a prévia do documento para conferir dados da contratada, contratante, escopo e cláusulas.",
      "Depois da conferência, emita a versão e use o histórico do documento para consultar versões já geradas.",
      "A cobrança continua sendo uma ação separada. O primeiro ciclo operacional pode ser aberto manualmente para definir responsáveis; depois disso, contratos recorrentes ativos recebem o ciclo do mês automaticamente.",
    ],
    checks: ["Dados jurídicos completos.", "Cliente correto.", "Prévia revisada antes da emissão."],
    note: "A emissão técnica do PDF não substitui revisão jurídica do texto utilizado pela empresa.",
    to: "/os/contratos",
    action: "Ir para Contratos",
  },
  {
    id: "ciclos",
    category: "Produção",
    icon: CalendarDays,
    title: "Abrir e acompanhar o ciclo mensal",
    summary: "Organize cada competência do cliente como uma unidade de planejamento e acompanhamento.",
    steps: [
      "No primeiro ciclo operacional do contrato, abra Ciclos Mensais e defina mês, prazo e responsáveis autorizados.",
      "Nos meses seguintes, contratos recorrentes ativos recebem o ciclo automaticamente, reutilizando os responsáveis do ciclo anterior e sem duplicar a mesma competência.",
      "Se o contrato estiver pausado, encerrado, fora da vigência ou ainda não possuir referência operacional anterior, o sistema não cria um novo ciclo automaticamente.",
      "Depois de abrir ou receber o ciclo automático, gere manualmente as tarefas de pauta/briefing, planejamento, roteiro, gravação e início de edição.",
      "Os entregáveis não nascem na abertura do ciclo: são gerados automaticamente quando a tarefa de edição entra em andamento.",
      "Acompanhe status, saúde, percentual e pendências do ciclo durante o mês.",
      "Não conclua o ciclo apenas para limpar a tela: feche quando a operação daquele mês estiver efetivamente encerrada.",
    ],
    checks: ["Competência correta.", "Responsável ativo.", "Prazo coerente com o contrato e a operação."],
    to: "/os/ciclos",
    action: "Ir para Ciclos",
  },
  {
    id: "tarefas",
    category: "Produção",
    icon: ListChecks,
    title: "Executar tarefas da produção",
    summary: "Controle quem faz o quê, em que prazo e em qual etapa do fluxo.",
    steps: [
      "Abra Tarefas para visualizar a fila operacional.",
      "Confira cliente, ciclo, tipo, prioridade, prazo e responsável antes de começar.",
      "Atualize o status conforme o trabalho realmente avança: Pendente, Em andamento ou Concluída; Cancelada fica reservada ao que não será executado.",
      "A tarefa de edição funciona como handoff: ao entrar em andamento, o sistema abre os entregáveis previstos no produto sem duplicar os já existentes.",
      "Conclua somente depois que a etapa correspondente tiver sido executada.",
    ],
    checks: ["Prazo atualizado.", "Responsável correto.", "Bloqueios/dependências resolvidos antes da conclusão."],
    to: "/os/tarefas",
    action: "Ir para Tarefas",
  },
  {
    id: "pecas",
    category: "Produção",
    icon: Film,
    title: "Gerenciar entregáveis e calendário editorial",
    summary: "Acompanhe o entregável da produção à publicação sem misturar prazo operacional com data editorial.",
    steps: [
      "Abra Entregáveis e use o Board simplificado: Produção → Aguardando cliente → Aprovado → Publicado.",
      "Ao editar um entregável, informe o Prazo operacional: a data limite para ele ficar pronto.",
      "Informe Publicação prevista quando o dia editorial estiver definido.",
      "Troque para Calendário para visualizar o mês; entregáveis sem data permanecem em Sem data de publicação.",
      "Quando o cliente aprovar, o entregável avança para Aprovado; a publicação real fecha o fluxo em Publicado.",
    ],
    checks: ["Prazo operacional ≠ publicação prevista.", "Responsável definido.", "Status acompanha o estado real do entregável."],
    to: "/os/pecas",
    action: "Abrir Entregáveis e Calendário",
  },
  {
    id: "roteiros",
    category: "IA e conteúdo",
    icon: Sparkles,
    title: "Criar e recuperar Roteiros IA",
    summary: "Use o chat para desenvolver roteiros e mantenha o histórico como referência da produção.",
    steps: [
      "Abra Roteiros IA; uma conversa pode ser iniciada sem vínculo imediato com cliente/ciclo.",
      "Descreva objetivo, produto, público, formato, duração e chamada para ação para obter uma resposta mais útil.",
      "Continue na mesma conversa quando estiver refinando o mesmo roteiro.",
      "Use o histórico lateral para reabrir conversas anteriores em vez de começar do zero.",
      "Quando o roteiro fizer parte de um entregável/ciclo, mantenha os vínculos e arquivos de produção organizados no fluxo correspondente.",
    ],
    checks: ["Briefing claro.", "Roteiro revisado por uma pessoa antes de virar gravação/publicação."],
    to: "/os/roteiros",
    action: "Ir para Roteiros IA",
  },
  {
    id: "financeiro",
    category: "Administração",
    icon: WalletCards,
    title: "Acompanhar financeiro",
    summary: "Consulte vencimentos, pagamento e saúde financeira sem misturar operação com contrato.",
    steps: [
      "Abra Financeiro para consultar os registros vinculados a contratos/ciclos.",
      "Revise vencimento, valor previsto, método e status de pagamento.",
      "Registre pagamento e comprovante somente com informação confirmada.",
      "Use observações para exceções operacionais, não para substituir os campos estruturados.",
      "Acompanhe renovação junto com contrato e ciclo, evitando decisões apenas pelo status financeiro isolado.",
    ],
    checks: ["Vencimento correto.", "Status de pagamento confirmado."],
    to: "/os/financeiro",
    action: "Ir para Financeiro",
  },
  {
    id: "drive",
    category: "Produção",
    icon: FolderOpen,
    title: "Usar a estrutura do Google Drive",
    summary: "Mantenha arquivos no padrão do Next OS para cliente, mês e etapa da produção.",
    steps: [
      "Use os botões de criação/sincronização de estrutura disponíveis em Cliente, Ciclo e Entregável.",
      "A raiz do cliente separa ativos fixos da organização mensal.",
      "Dentro do mês, use Roteiros, Selecionados e Entregáveis. Os brutos ficam no dispositivo de captura; só fotos e vídeos escolhidos para edição sobem ao Drive.",
      "Não crie uma segunda estrutura manual para o mesmo cliente/mês se o Next OS já possui a pasta vinculada.",
      "Use Link do arquivo no entregável apenas para um arquivo específico; a pasta do fluxo é tratada separadamente.",
    ],
    checks: ["Cliente e ciclo corretos antes de criar pasta.", "Arquivo final não deve ficar misturado com bruto."],
  },
  {
    id: "usuarios",
    category: "Administração",
    icon: Settings,
    title: "Gerenciar usuários e permissões",
    summary: "Libere somente os módulos necessários e mantenha acesso separado por papel.",
    steps: [
      "Abra Usuários e acessos e crie o perfil com nome, e-mail e papel correto.",
      "Revise os módulos habilitados: eles nunca podem ampliar o limite máximo do papel.",
      "Envie o convite Base44 e aguarde o primeiro acesso para ativação do perfil quando aplicável.",
      "Use suspensão para bloquear temporariamente e revogação quando o acesso não deve continuar.",
      "Nunca compartilhe uma única conta entre operadores para contornar a gestão de acesso.",
    ],
    checks: ["E-mail correto antes do convite.", "Princípio do menor acesso."],
    to: "/os/config/usuarios",
    action: "Ir para Usuários e acessos",
  },
  {
    id: "problemas",
    category: "Ajuda",
    icon: CircleHelp,
    title: "Problemas comuns e o que verificar",
    summary: "Checklist rápido antes de tratar um comportamento como falha do sistema.",
    steps: [
      "Acesso negado: confira se o perfil está ativo e se o módulo está habilitado para o papel.",
      "Dados não aparecem: use Atualizar na tela e confirme se o registro pertence ao cliente/ciclo esperado.",
      "Entregável não aparece no calendário: informe Publicação prevista; Prazo operacional não alimenta o calendário.",
      "Roteiro não aparece: reabra a conversa pelo histórico e confirme que está usando a conversa correta.",
      "Drive incompleto: execute a criação/sincronização da estrutura pelo próprio Next OS antes de criar pastas manualmente.",
      "PDF estranho: gere novamente a prévia atual; documentos antigos não são reformatados retroativamente.",
    ],
    checks: ["Registre o caminho da tela e a mensagem exibida ao reportar um erro."],
  },
];

const CATEGORY_ORDER = ["Comece por aqui", "Comercial", "Produção", "IA e conteúdo", "Administração", "Ajuda"];

function GuideCard({ guide, defaultOpen = false }) {
  const Icon = guide.icon;
  return (
    <details id={guide.id} open={defaultOpen} className="os-doc-card group rounded-2xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-start gap-3 p-4 sm:p-5">
        <div className="mt-0.5 rounded-xl border border-next-pink/20 bg-next-pink/10 p-2 text-next-pink"><Icon className="h-4 w-4" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground sm:text-base">{guide.title}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-sm">{guide.summary}</p>
        </div>
        <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>

      <div className="border-t border-border px-4 pb-5 pt-4 sm:px-5">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">Passo a passo</p>
            <ol className="space-y-3">
              {guide.steps.map((step, index) => (
                <li key={step} className="flex gap-3 text-sm leading-6 text-foreground/80">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-black text-next-pink">{index + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <aside className="space-y-3">
            <div className="rounded-xl border border-border bg-secondary/60 p-4">
              <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-foreground"><CheckCircle2 className="h-4 w-4 text-green-400" /> Antes de concluir</p>
              <div className="space-y-2">{guide.checks.map((check) => <p key={check} className="text-xs leading-5 text-muted-foreground">• {check}</p>)}</div>
            </div>
            {guide.note ? <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/5 p-4 text-xs leading-5 text-yellow-200"><span className="font-bold">Atenção: </span>{guide.note}</div> : null}
            {guide.to ? <Link to={guide.to} className="flex w-full items-center justify-center rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-next-pink/90">{guide.action}</Link> : null}
          </aside>
        </div>
      </div>
    </details>
  );
}

export default function OSDocs() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Todos");

  const filteredGuides = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return OPERATION_GUIDES.filter((guide) => {
      const categoryMatch = category === "Todos" || guide.category === category;
      if (!categoryMatch) return false;
      if (!term) return true;
      const haystack = [guide.title, guide.summary, guide.category, ...guide.steps, ...guide.checks].join(" ").toLocaleLowerCase("pt-BR");
      return haystack.includes(term);
    });
  }, [search, category]);

  return (
    <div className="os-page mx-auto w-full max-w-7xl">
      <header className="os-page-header mb-6 rounded-3xl border border-border bg-card p-5 sm:p-7">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-3xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-next-pink/20 bg-next-pink/10 px-3 py-1 text-xs font-semibold text-next-pink"><BookOpenCheck className="h-3.5 w-3.5" /> Treinamento interno</div>
            <h1 className="text-2xl font-black text-foreground sm:text-3xl">Manual de Operação do Next OS</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Fluxo operacional: CRM → Proposta → Contrato → Cobrança → Ciclo → Tarefas → Entregáveis, preservando IA, PDFs, Drive e controles de acesso.</p>
          </div>
          <div className="os-filter-fields relative w-full xl:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar..." type="search" aria-label="Buscar no manual" className="w-full rounded-xl border border-border bg-secondary py-3 pl-10 pr-4 text-sm text-foreground outline-none focus:border-next-pink/50" />
          </div>
        </div>
      </header>

      <section className="mb-6">
        <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="text-lg font-black text-foreground">Comece nesta ordem</h2><p className="text-xs text-muted-foreground">Fluxo recomendado para não criar operação desconectada.</p></div></div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {QUICK_START.map((item) => (
            <Link key={item.number} to={item.to} className="os-doc-step rounded-2xl border border-border bg-card p-4 transition-colors hover:border-next-pink/30">
              <span className="text-[10px] font-black tracking-[0.2em] text-next-pink">ETAPA {item.number}</span>
              <p className="mt-2 text-sm font-bold text-foreground">{item.title}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.text}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="mb-6 rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center gap-2"><BriefcaseBusiness className="h-4 w-4 text-next-cyan" /><h2 className="text-sm font-bold text-foreground">Atalhos de Produção</h2></div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {PRODUCTION_SHORTCUTS.map((shortcut) => (
            <Link key={shortcut.to} to={shortcut.to} className="rounded-xl border border-border bg-secondary p-3 transition-colors hover:border-next-pink/30">
              <p className="text-sm font-semibold text-foreground">{shortcut.label}</p>
              <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{shortcut.description}</p>
            </Link>
          ))}
        </div>
      </section>

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {["Todos", ...CATEGORY_ORDER].map((item) => (
          <button key={item} type="button" onClick={() => setCategory(item)} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${category === item ? "border-next-pink bg-next-pink text-white" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>{item}</button>
        ))}
      </div>

      {filteredGuides.length ? (
        <div className="space-y-3">
          {filteredGuides.map((guide, index) => <GuideCard key={guide.id} guide={guide} defaultOpen={!search && category === "Todos" && index === 0} />)}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <AlertTriangle className="mx-auto h-5 w-5 text-yellow-400" />
          <p className="mt-3 text-sm font-semibold text-foreground">Nenhum guia encontrado</p>
          <p className="mt-1 text-xs text-muted-foreground">Tente outro termo ou selecione Todos.</p>
        </div>
      )}

      <footer className="mt-6 rounded-2xl border border-border bg-secondary/40 p-4 text-xs leading-5 text-muted-foreground">
        Este manual descreve o fluxo operacional do Next OS. A disponibilidade de cada módulo e ação continua sendo definida pelo papel e pelas permissões do usuário.
      </footer>
    </div>
  );
}
