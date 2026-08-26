import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  CloudUpload,
  FileCheck2,
  FilePenLine,
  FileText,
  FolderTree,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageCircle,
  PlayCircle,
  ReceiptText,
  Send,
  ShieldCheck,
  UserRoundCog,
  Video,
  WalletCards,
  WandSparkles,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import NextLogo from "@/components/NextLogo";

const PLANS = {
  start: {
    name: "Start",
    monthly: 197,
    setup: 690,
    kicker: "Para organizar e acelerar",
    description: "Vendas, produção e financeiro básico com IA para propostas e roteiros.",
    features: [
      "CRM de clientes",
      "Propostas personalizadas com IA",
      "Contratos em PDF",
      "Projetos, ciclos, tarefas e agenda",
      "Briefing direto pelo WhatsApp",
      "Entregáveis + calendário editorial",
      "Roteiros de gravação com IA",
      "Drive automatizado por cliente",
      "Usuários, perfis e responsáveis",
      "Contas a receber e pagar",
      "Até 5 usuários",
    ],
  },
  business: {
    name: "Business",
    monthly: 397,
    setup: 1290,
    kicker: "Para controlar a operação inteira",
    featured: true,
    description: "Tudo do Start + Central IA, financeiro completo e Portal do Cliente.",
    features: [
      "Tudo do plano Start",
      "Central de Inteligência Artificial",
      "Mapeamento da operação em chat",
      "Prioridades, atrasos e riscos",
      "Relatórios gerados em PDF",
      "Caixa e fluxo de caixa",
      "DRE e rentabilidade",
      "Balanço e patrimônio",
      "Portal do Cliente pelo WhatsApp",
      "Até 15 usuários",
    ],
  },
};

const FAQS = [
  ["O Next OS é só para agências?", "Não. Ele atende quem vende e entrega projetos ou produção criativa: agências, videomakers, filmmakers, designers, desenvolvedores, freelancers e equipes de conteúdo."],
  ["O que a IA realmente faz?", "No Start, ajuda com propostas e roteiros. No Business, a Central IA também consulta a operação, identifica prioridades, atrasos e riscos e gera relatórios em PDF."],
  ["Contrato, financeiro e projeto ficam conectados?", "Sim. O fluxo reaproveita os dados já cadastrados e reduz etapas manuais entre venda, contrato, financeiro e projeto/ciclo."],
  ["Posso usar o WhatsApp no processo?", "Sim. O sistema facilita envio de briefing e, no Business, o compartilhamento do Portal do Cliente diretamente pelo WhatsApp."],
  ["Como funciona o Google Drive?", "Cada cliente pode ter uma estrutura organizada por ativos fixos e competência, com roteiros, material bruto, seleção para edição e entregáveis finais centralizados no Next OS."],
  ["Posso dividir o trabalho entre videomaker e editor?", "Sim. Você cria usuários, define responsáveis e mantém tarefas, arquivos e etapas vinculados ao mesmo cliente e ciclo."],
  ["O cliente entra no meu sistema?", "Não. No Business, ele recebe um link próprio para acompanhar andamento, agenda, entregáveis, arquivos e informações financeiras sem acessar seu ambiente interno."],
  ["Preciso saber escrever roteiro?", "Não. O agente ajuda a estruturar gancho, falas, cenas, takes, sequência e CTA."],
  ["O pagamento é seguro?", "Sim. O checkout e o processamento do pagamento são realizados pelo Stripe."],
];

const FLOW_STEPS = [
  ["01", "Proposta com IA", "Estrutura comercial e PDF com muito menos trabalho manual.", WandSparkles],
  ["02", "Cliente no CRM", "Dados organizados para alimentar o restante do fluxo.", UserRoundCog],
  ["03", "Contrato em PDF", "Documento personalizado a partir do que foi vendido.", FilePenLine],
  ["04", "Financeiro", "Contas vinculadas ao contrato e à operação.", WalletCards],
  ["05", "Projeto ou ciclo", "Transforme a venda em execução organizada.", Workflow],
  ["06", "Tarefas e agenda", "Responsáveis, prazos, gravações e compromissos.", CalendarDays],
  ["07", "Briefing no WhatsApp", "Coleta de informações sem depender de mensagens soltas.", MessageCircle],
  ["08", "Roteiro com IA", "Gancho, fala, takes, cenas e CTA para gravar com clareza.", Video],
  ["09", "Entregáveis", "Cada entrega com responsável, prazo e status próprio.", FileCheck2],
  ["10", "Calendário editorial", "Veja o que está planejado, agendado e publicado.", LayoutDashboard],
  ["11", "Portal do Cliente", "No Business, o cliente acompanha pelo link enviado no WhatsApp.", Send],
];

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

function scrollToSection(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function Eyebrow({ children, cyan = false }) {
  return (
    <p className={`text-[10px] font-black uppercase tracking-[.22em] sm:text-[11px] ${cyan ? "text-next-cyan" : "text-next-pink"}`}>
      {children}
    </p>
  );
}

function NextOSWordmark({ compact = false }) {
  return (
    <div className="flex items-center gap-1.5" aria-label="Next OS">
      <NextLogo size="md" className={compact ? "!h-6 sm:!h-7" : "!h-7 sm:!h-8"} />
      <span className={`${compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-[1.7rem]"} -translate-y-[1px] font-black lowercase leading-none tracking-[-.06em] bg-gradient-to-r from-fuchsia-500 via-violet-500 to-cyan-400 bg-clip-text text-transparent`}>os</span>
    </div>
  );
}

function CTA({ children, onClick, secondary = false, className = "" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${secondary ? "border border-white/12 bg-white/[.035] text-white/85 hover:border-white/20 hover:bg-white/[.065]" : "bg-next-pink text-white shadow-[0_12px_40px_rgba(236,36,187,.22)] hover:-translate-y-0.5 hover:brightness-110"} inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-black transition duration-300 ${className}`}
    >
      {children}{secondary ? null : <ArrowRight className="h-4 w-4" />}
    </button>
  );
}

function BrowserFrame({ title, children, accent = "pink", className = "" }) {
  const accentClass = accent === "cyan" ? "text-next-cyan" : "text-next-pink";
  return (
    <div className={`overflow-hidden rounded-[1.75rem] border border-white/10 bg-[#090909] shadow-[0_30px_100px_rgba(0,0,0,.45)] ${className}`}>
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[.025] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-red-400/60" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-300/60" />
          <span className="h-2.5 w-2.5 rounded-full bg-green-400/60" />
        </div>
        <span className={`text-[9px] font-black uppercase tracking-[.18em] sm:text-[10px] ${accentClass}`}>{title}</span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}

function SoftCard({ icon: Icon, title, text, accent = "pink" }) {
  const accentClass = accent === "cyan" ? "text-next-cyan bg-next-cyan/8 border-next-cyan/15" : "text-next-pink bg-next-pink/8 border-next-pink/15";
  return (
    <div className="group rounded-3xl border border-white/9 bg-white/[.022] p-5 transition duration-300 hover:-translate-y-1 hover:border-white/16 hover:bg-white/[.035] sm:p-6">
      <div className={`inline-flex rounded-xl border p-2.5 ${accentClass}`}><Icon className="h-5 w-5" /></div>
      <h3 className="mt-5 text-lg font-black tracking-tight">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-white/46">{text}</p>
    </div>
  );
}

function OSMockShell({ title, subtitle, accent = "pink", children, className = "" }) {
  const accentClass = accent === "cyan" ? "text-next-cyan" : "text-next-pink";
  return (
    <div className={`overflow-hidden rounded-[1.65rem] border border-white/10 bg-[#090909] shadow-[0_28px_90px_rgba(0,0,0,.42)] ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-white/8 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className={`text-[10px] font-black uppercase tracking-[.17em] ${accentClass}`}>{title}</p>
          <p className="mt-1 truncate text-[10px] text-white/30 sm:text-[11px]">{subtitle}</p>
        </div>
        <span className="h-2 w-2 shrink-0 rounded-full bg-green-400 shadow-[0_0_14px_rgba(74,222,128,.65)]" />
      </div>
      <div className="p-3 sm:p-4">{children}</div>
    </div>
  );
}

function MockMetric({ label, value, tone = "white" }) {
  const valueClass = tone === "pink" ? "text-next-pink" : tone === "cyan" ? "text-next-cyan" : tone === "green" ? "text-green-300" : tone === "yellow" ? "text-yellow-300" : "text-white";
  return (
    <div className="rounded-xl border border-white/8 bg-white/[.022] px-3 py-2.5">
      <p className="text-[8px] uppercase tracking-wide text-white/28 sm:text-[9px]">{label}</p>
      <p className={`mt-1 text-sm font-black sm:text-base ${valueClass}`}>{value}</p>
    </div>
  );
}

function MockStatus({ children, tone = "cyan" }) {
  const classes = tone === "green"
    ? "border-green-400/20 bg-green-400/10 text-green-300"
    : tone === "pink"
      ? "border-next-pink/20 bg-next-pink/10 text-next-pink"
      : tone === "yellow"
        ? "border-yellow-400/20 bg-yellow-400/10 text-yellow-300"
        : "border-next-cyan/20 bg-next-cyan/10 text-next-cyan";
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[8px] font-bold sm:text-[9px] ${classes}`}>{children}</span>;
}

export default function NextOSLanding() {
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [form, setForm] = useState({ empresaNome: "", adminNome: "", adminEmail: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(null);
  const canceled = useMemo(() => new URLSearchParams(window.location.search).get("checkout") === "cancelado", []);

  useEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    const frame = window.requestAnimationFrame(() => window.scrollTo(0, 0));
    const timer = window.setTimeout(() => window.scrollTo(0, 0), 80);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.history.scrollRestoration = previousRestoration;
    };
  }, []);

  const goTo = (id) => {
    setMenuOpen(false);
    scrollToSection(id);
  };

  const beginCheckout = async (event) => {
    event.preventDefault();
    if (!selectedPlan || loading) return;
    setLoading(true);
    setError("");
    try {
      const result = unwrapBase44FunctionResponse(await base44.functions.invoke("createNextOSCheckout", {
        plano: selectedPlan,
        empresaNome: form.empresaNome,
        adminNome: form.adminNome,
        adminEmail: form.adminEmail,
      }));
      if (!result?.checkoutUrl) throw new Error("O checkout não retornou um endereço de pagamento.");
      window.location.assign(result.checkoutUrl);
    } catch (caught) {
      const checkoutError = normalizeBase44FunctionError(caught);
      setError(checkoutError.message || "Não foi possível abrir o pagamento agora.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#050505] text-white selection:bg-next-pink/30">
      <header className="sticky top-0 z-[80] border-b border-white/8 bg-[#050505]/88 backdrop-blur-2xl">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center justify-between px-5 sm:h-[72px] sm:px-8">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex items-center" aria-label="Voltar ao topo">
            <NextOSWordmark />
          </button>
          <nav className="hidden items-center gap-7 text-sm text-white/52 lg:flex">
            <button onClick={() => goTo("problema")} className="transition hover:text-white">O problema</button>
            <button onClick={() => goTo("automacoes")} className="transition hover:text-white">Como funciona</button>
            <button onClick={() => goTo("ia")} className="transition hover:text-white">IA</button>
            <button onClick={() => goTo("planos")} className="transition hover:text-white">Planos</button>
            <button onClick={() => goTo("planos")} className="rounded-xl bg-next-pink px-4 py-2.5 font-black text-white shadow-[0_10px_30px_rgba(236,36,187,.18)] transition hover:brightness-110">Conhecer o Next OS</button>
          </nav>
          <button type="button" onClick={() => setMenuOpen((value) => !value)} className="rounded-xl border border-white/10 bg-white/[.025] p-2 text-white/75 lg:hidden" aria-label="Abrir menu">
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {menuOpen ? (
          <div className="border-t border-white/8 bg-[#080808]/98 px-5 py-4 lg:hidden">
            {[['problema','O problema'],['automacoes','Como funciona'],['ia','IA'],['planos','Planos']].map(([id,label]) => <button key={id} onClick={() => goTo(id)} className="block w-full rounded-xl px-3 py-3 text-left text-sm text-white/70 hover:bg-white/[.04]">{label}</button>)}
            <button onClick={() => goTo("planos")} className="mt-2 w-full rounded-xl bg-next-pink px-4 py-3 text-sm font-black">Conhecer o Next OS</button>
          </div>
        ) : null}
      </header>

      <section className="relative overflow-hidden border-b border-white/8 px-5 py-16 sm:px-8 sm:py-24 lg:py-28">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_10%_15%,rgba(236,36,187,.20),transparent_30%),radial-gradient(circle_at_86%_18%,rgba(34,211,238,.15),transparent_30%)]" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-next-pink/50 to-transparent" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.02fr_.98fr] lg:gap-14">
          <div className="max-w-3xl">
            <Eyebrow>Gestão precisa de fluxo</Eyebrow>
            <h1 className="mt-5 text-5xl font-black leading-[.92] tracking-[-.055em] sm:text-7xl lg:text-[5.4rem]">
              <span className="block text-white">Feche</span>
              <span className="block text-white">Organize</span>
              <span className="block text-white">Entregue</span>
              <span className="mt-3 block bg-gradient-to-r from-next-pink via-violet-500 to-next-cyan bg-clip-text text-transparent">com IA e</span>
              <span className="block bg-gradient-to-r from-next-pink via-violet-500 to-next-cyan bg-clip-text text-transparent">Automação.</span>
            </h1>
            <div className="mt-6 max-w-2xl space-y-2 text-base leading-7 text-white/58 sm:text-lg">
              <p>Propostas, contratos, projetos, tarefas, agenda, entregáveis e Drive no mesmo fluxo.</p>
              <p className="font-semibold text-white/82">Menos trabalho manual. Mais clareza para vender e entregar.</p>
            </div>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <CTA onClick={() => goTo("automacoes")}>Ver o fluxo na prática</CTA>
              <CTA secondary onClick={() => goTo("planos")}>Conhecer os planos</CTA>
            </div>
            <div className="mt-7 flex flex-wrap gap-2">
              {["Propostas e roteiros com IA", "Automação do fluxo", "Drive + equipe conectada"].map((item) => <span key={item} className="inline-flex items-center gap-1.5 rounded-full border border-white/9 bg-white/[.025] px-3 py-1.5 text-[11px] font-semibold text-white/58"><Check className="h-3.5 w-3.5 text-next-cyan" />{item}</span>)}
            </div>
            <p className="mt-6 text-xs text-white/34">Para agências, videomakers, filmmakers, designers, desenvolvedores e freelancers.</p>
          </div>

          <div className="relative mx-auto w-full max-w-xl">
            <div className="pointer-events-none absolute -inset-8 rounded-full bg-next-pink/10 blur-3xl" />
            <BrowserFrame title="Next OS · operação conectada" accent="cyan" className="relative">
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-2xl border border-next-pink/18 bg-next-pink/[.045] p-4">
                  <div><p className="text-[9px] font-bold uppercase tracking-[.16em] text-white/32">Cliente</p><p className="mt-1 text-base font-black">Studio Aurora</p></div>
                  <span className="rounded-full border border-green-400/20 bg-green-400/10 px-2.5 py-1 text-[9px] font-black text-green-300">CRM ATIVO</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[[WandSparkles,"Proposta IA","PDF comercial"],[FilePenLine,"Contrato","PDF personalizado"],[WalletCards,"Financeiro","Cobranças vinculadas"],[Workflow,"Projeto / ciclo","Tarefas + agenda"]].map(([Icon,title,text]) => <div key={title} className="rounded-2xl border border-white/8 bg-white/[.022] p-3.5"><Icon className="h-4 w-4 text-next-cyan" /><p className="mt-2 text-xs font-black">{title}</p><p className="mt-1 text-[10px] text-white/35">{text}</p></div>)}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[['Tarefas','12'],['Entregáveis','9/12'],['Agenda','3 hoje']].map(([a,b]) => <div key={a} className="rounded-xl border border-white/8 bg-black/35 px-3 py-2.5"><p className="text-[9px] text-white/30">{a}</p><p className="mt-1 text-xs font-black text-white/80">{b}</p></div>)}
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-next-cyan/15 bg-next-cyan/[.035] px-3 py-2.5 text-[10px] font-semibold text-white/58"><Zap className="h-4 w-4 text-next-cyan" />Uma etapa alimenta a próxima.</div>
              </div>
            </BrowserFrame>
          </div>
        </div>
      </section>

      {canceled ? <div className="mx-auto mt-6 max-w-7xl px-5 sm:px-8"><div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">Pagamento cancelado. Nenhuma cobrança foi concluída.</div></div> : null}

      <section id="problema" className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <Eyebrow cyan>A dor de quem vende serviço</Eyebrow>
            <h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">O problema não é falta de trabalho. É falta de fluxo.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/48 sm:text-base">Quando venda, contrato, briefing, arquivos e produção dependem da memória, a operação fica lenta antes mesmo da entrega começar.</p>
          </div>
          <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <SoftCard icon={ReceiptText} title="A proposta demora" text="O cliente pediu orçamento e você ainda está montando texto, preço e PDF." />
            <SoftCard icon={FileCheck2} title="O contrato vira retrabalho" text="A venda fecha, mas começa outra sequência manual para documento e cobrança." accent="cyan" />
            <SoftCard icon={Video} title="Faltam ideias para gravar" text="Gancho, fala, cena e sequência ainda começam do zero em toda produção." />
            <SoftCard icon={MessageCircle} title="O briefing se perde" text="Informações importantes ficam espalhadas em mensagens e áudios do WhatsApp." accent="cyan" />
            <SoftCard icon={UserRoundCog} title="A equipe não sabe o próximo passo" text="Sem responsáveis claros, uma tarefa espera pela outra e os prazos escorregam." />
            <SoftCard icon={FolderTree} title="Arquivos ficam espalhados" text="Links soltos, pastas diferentes e material bruto misturado atrasam quem precisa editar." accent="cyan" />
          </div>
        </div>
      </section>

      <section id="automacoes" className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <Eyebrow>Da proposta à entrega</Eyebrow>
            <h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">Da venda à entrega, tudo conversa.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/48 sm:text-base">Cada etapa nasce com contexto para a próxima. Menos copiar, colar, procurar e cobrar.</p>
          </div>

          <div className="relative mt-12">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {FLOW_STEPS.map(([number,title,text,Icon], index) => <div key={number} className="relative rounded-2xl border border-white/9 bg-white/[.022] p-4 transition hover:border-white/15 hover:bg-white/[.035] sm:p-5"><div className="flex items-start gap-3"><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${index % 2 === 0 ? 'border-next-pink/18 bg-next-pink/[.06] text-next-pink' : 'border-next-cyan/18 bg-next-cyan/[.06] text-next-cyan'}`}><Icon className="h-4 w-4" /></div><div><p className="text-[9px] font-black uppercase tracking-[.18em] text-white/28">Etapa {number}</p><h3 className="mt-1 text-sm font-black sm:text-base">{title}</h3><p className="mt-1.5 text-xs leading-5 text-white/42">{text}</p></div></div></div>)}
            </div>
          </div>

          <div className="mt-14 grid gap-5 lg:grid-cols-12">
            <OSMockShell title="CRM" subtitle="leads e clientes · primeira etapa do fluxo comercial" accent="cyan" className="lg:col-span-7">
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6"><MockMetric label="Total" value="10" /><MockMetric label="Leads" value="6" tone="pink" /><MockMetric label="Ativos" value="3" tone="green" /><MockMetric label="Pausados" value="0" /><MockMetric label="Encerrados" value="1" /><MockMetric label="Com contratos" value="2" tone="cyan" /></div>
              <div className="mt-3 overflow-hidden rounded-xl border border-white/8">
                <div className="grid grid-cols-[1.1fr_.9fr_.8fr_.55fr] gap-2 border-b border-white/8 bg-white/[.025] px-3 py-2 text-[8px] font-black uppercase tracking-wide text-white/28"><span>Nome</span><span>Contato</span><span>Origem</span><span>Status</span></div>
                {[['Edmar Serra','comercial@empresa.com','Indicação','Ativo'],['Gilielton Sousa Silva','zephones.slz@gmail.com','Indicação','Ativo'],['Dagilla Lopes','dagillalopes@email.com','Indicação','Ativo']].map(([name,email,source,status]) => <div key={name} className="grid grid-cols-[1.1fr_.9fr_.8fr_.55fr] items-center gap-2 border-b border-white/6 px-3 py-2.5 text-[9px] last:border-0"><div className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-next-pink/12 font-black text-next-pink">{name[0]}</span><span className="truncate font-black">{name}</span></div><span className="truncate text-white/38">{email}</span><span className="text-white/38">{source}</span><MockStatus tone="green">{status}</MockStatus></div>)}
              </div>
            </OSMockShell>

            <OSMockShell title="Propostas IA" subtitle="assistente comercial · busca no CRM · exportação em PDF" className="lg:col-span-5">
              <div className="grid grid-cols-[90px_1fr] gap-2 sm:grid-cols-[110px_1fr]">
                <div className="rounded-xl border border-white/8 bg-white/[.018] p-2"><div className="rounded-lg bg-next-pink px-2 py-2 text-center text-[8px] font-black text-white">+ Novo chat</div><div className="mt-2 rounded-lg border border-white/8 px-2 py-2 text-[8px] text-white/25">Buscar conversa...</div><p className="mt-4 text-[8px] text-white/22">Nenhuma conversa ainda.</p></div>
                <div className="space-y-2"><div className="max-w-[86%] rounded-xl border border-white/8 bg-white/[.035] p-3 text-[9px] leading-4 text-white/60"><strong className="text-white">Assistente de Propostas IA</strong><br/>Qual é o nome do cliente ou lead para quem vamos criar a proposta?</div><div className="ml-auto max-w-[72%] rounded-xl bg-next-pink px-3 py-2 text-[9px] font-semibold">Criar proposta para gestão de marketing</div><div className="max-w-[88%] rounded-xl border border-white/8 bg-white/[.035] p-3 text-[9px] leading-4 text-white/60">Encontrei 3 cadastros compatíveis:<br/><span className="text-next-pink">1.</span> Dagilla Lopes · Ativo<br/><span className="text-next-pink">2.</span> Domingos dos Santos Filho<br/><span className="text-next-pink">3.</span> Rafael Eduardo · Lead</div><div className="flex gap-1.5"><span className="rounded-md border border-next-pink/20 bg-next-pink/8 px-2 py-1 text-[8px] text-next-pink">PDF Cliente</span><span className="rounded-md border border-white/8 px-2 py-1 text-[8px] text-white/45">Copiar</span></div></div>
              </div>
            </OSMockShell>

            <OSMockShell title="Contratos" subtitle="fluxo comercial → operacional" className="lg:col-span-12">
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6"><MockMetric label="Ativos" value="2" tone="green" /><MockMetric label="Em proposta" value="0" /><MockMetric label="A vencer" value="0" /><MockMetric label="Inadimplentes" value="4" tone="yellow" /><MockMetric label="Ticket médio" value="R$ 840" tone="cyan" /><MockMetric label="Encerrados" value="0" /></div>
              <div className="mt-3 overflow-hidden rounded-xl border border-white/8">
                {[['Prestação de Serviços Digitais','Gilielton Sousa Silva','R$ 1.290,00','agosto de 2026'],['Prestação de Serviços de Marketing','Dagilla Lopes','R$ 390,00','agosto de 2026']].map(([contract,client,value,cycle]) => <div key={client} className="grid gap-2 border-b border-white/6 px-3 py-3 last:border-0 sm:grid-cols-[1.3fr_.8fr_.55fr_.8fr_auto] sm:items-center"><div><p className="text-[10px] font-black">{contract}</p><p className="mt-1 text-[8px] text-white/28">CTR-20260826 · contrato ativo</p></div><p className="text-[9px] text-white/55">{client}</p><p className="text-[10px] font-black">{value}</p><div><p className="text-[9px] text-white/60">{cycle}</p><p className="text-[8px] text-white/28">Ciclo atual gerado</p></div><div className="flex flex-wrap gap-1.5"><MockStatus tone="green">Cobranças geradas</MockStatus><MockStatus>Ciclo gerado</MockStatus></div></div>)}
              </div>
            </OSMockShell>
          </div>

          <div className="mt-9 grid items-center gap-8 lg:grid-cols-2">
            <div className="max-w-xl"><Eyebrow cyan>Venda mais rápido</Eyebrow><h3 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Proposta pronta. Cliente cadastrado. Contrato conectado.</h3><p className="mt-4 text-sm leading-7 text-white/48">A experiência comercial do Next OS começa no CRM, passa pelo agente de propostas e continua no contrato, sem perder o contexto do cliente.</p></div>
            <div className="rounded-3xl border border-next-pink/18 bg-next-pink/[.035] p-5"><p className="text-[10px] font-black uppercase tracking-[.18em] text-next-pink">1 clique depois da venda</p><div className="mt-4 grid gap-2 sm:grid-cols-3">{[[FileText,'Contrato PDF'],[WalletCards,'Financeiro'],[Workflow,'Projeto / ciclo']].map(([Icon,label]) => <div key={label} className="rounded-xl border border-white/8 bg-black/25 p-3"><Icon className="h-4 w-4 text-next-cyan" /><p className="mt-2 text-xs font-black">{label}</p></div>)}</div></div>
          </div>

          <div className="mt-12 text-center"><CTA onClick={() => goTo("ia")}>Ver como a IA acelera o resto</CTA></div>
        </div>
      </section>

      <section className="px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <Eyebrow cyan>Como o Next OS se organiza</Eyebrow>
            <h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">Ciclo, tarefa e entrega no mesmo fluxo</h2>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/48">Mockups inspirados na interface real do sistema para mostrar como a operação se conecta sem poluir a página.</p>
          </div>

          <div className="mt-10 grid gap-5 lg:grid-cols-12">
            <OSMockShell title="Ciclos" subtitle="saúde da operação · progresso · responsáveis · financeiro" className="lg:col-span-7">
              <div className="grid grid-cols-4 gap-2">
                <MockMetric label="Ativos" value="2" tone="pink" />
                <MockMetric label="Em atenção" value="1" tone="yellow" />
                <MockMetric label="Prazo vencido" value="0" />
                <MockMetric label="Concluídos" value="0" tone="green" />
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {[['Gilielton Sousa Silva','71%','Atenção','9/12','R$ 1.290,00'],['Dagilla Lopes','83%','Saudável','1/4','R$ 390,00']].map(([cliente,progress,status,deliverables,finance]) => <div key={cliente} className="rounded-2xl border border-white/8 bg-white/[.018] p-3.5"><div className="flex items-start justify-between gap-2"><div><p className="text-xs font-black">Ciclo agosto de 2026</p><p className="mt-1 text-[10px] text-white/35">{cliente} · responsáveis: Douglas, Jacob, João</p></div><MockStatus tone={status === 'Saudável' ? 'cyan' : 'yellow'}>{status}</MockStatus></div><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan" style={{ width: progress }} /></div><div className="mt-3 grid grid-cols-3 gap-2 text-[9px]"><div className="rounded-lg border border-white/8 p-2"><span className="text-white/28">Tarefas</span><p className="mt-1 font-black">5/7</p></div><div className="rounded-lg border border-white/8 p-2"><span className="text-white/28">Entregáveis</span><p className="mt-1 font-black">{deliverables}</p></div><div className="rounded-lg border border-white/8 p-2"><span className="text-white/28">Financeiro</span><p className="mt-1 font-black">{finance}</p></div></div><div className="mt-3 flex gap-2"><span className="rounded-lg border border-white/8 px-2 py-1 text-[8px] text-white/55">Abrir Drive</span><span className="rounded-lg border border-next-pink/20 bg-next-pink/8 px-2 py-1 text-[8px] text-next-pink">Compartilhar</span></div></div>)}
              </div>
            </OSMockShell>

            <OSMockShell title="Tarefas" subtitle="checklist operacional por ciclo · responsáveis · agenda" accent="cyan" className="lg:col-span-5">
              <div className="grid grid-cols-4 gap-2"><MockMetric label="Total" value="13" /><MockMetric label="Concluídas" value="10" tone="green" /><MockMetric label="Atrasadas" value="0" /><MockMetric label="Pendentes" value="3" tone="yellow" /></div>
              <div className="mt-3 space-y-2">
                {[['Gilielton Sousa Silva','71%','5/7'],['Dagilla Lopes','83%','5/6']].map(([name,progress,count],index) => <div key={name} className="rounded-xl border border-white/8 bg-white/[.018] p-3"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><MockStatus tone="pink">CICLO</MockStatus><p className="text-[11px] font-black">{name}</p></div><p className="text-[10px] font-black">{progress}</p></div><p className="mt-1 text-[9px] text-white/30">{count} concluídas · 0 atrasadas · prazo 31/08/2026</p><div className="mt-2 h-1 overflow-hidden rounded-full bg-white/8"><div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan" style={{ width: progress }} /></div>{index === 1 ? <div className="mt-3 rounded-lg border border-next-cyan/15 bg-next-cyan/[.035] p-2.5"><div className="flex items-center justify-between"><p className="text-[10px] font-black">6. Iniciar edição e abrir entregáveis do mês</p><MockStatus>Em andamento</MockStatus></div><p className="mt-1 text-[9px] text-white/30">Responsável: João</p><div className="mt-2 grid grid-cols-3 gap-1.5 text-[8px] text-white/55"><span className="rounded-md border border-white/8 p-1.5">Seleção</span><span className="rounded-md border border-white/8 p-1.5">Ativos fixos</span><span className="rounded-md border border-white/8 p-1.5">Finalizados</span></div></div> : null}</div>)}
              </div>
            </OSMockShell>

            <OSMockShell title="Entregáveis" subtitle="produção · aprovação · publicação · calendário editorial" className="lg:col-span-12">
              <div className="grid grid-cols-4 gap-2"><MockMetric label="Total" value="16" /><MockMetric label="Publicados" value="10" tone="green" /><MockMetric label="Aguardando aprovação" value="0" /><MockMetric label="Em produção" value="6" tone="pink" /></div>
              <div className="mt-3 grid gap-2 lg:grid-cols-4">
                {[['Edição','2'],['Aprovação interna','0'],['Aprovação do cliente','0'],['Aprovado pelo cliente','0']].map(([title,count],index) => <div key={title} className="min-h-32 rounded-xl border border-white/8 bg-white/[.015] p-3"><div className="flex items-center justify-between"><p className="text-[10px] font-black">{title}</p><span className="text-[9px] text-white/30">{count}</span></div>{index === 0 ? <div className="mt-3 space-y-2">{[['Dagilla Lopes','4 entregáveis','25%'],['Gilielton Sousa Silva','12 entregáveis','75%']].map(([name,total,progress]) => <div key={name} className="rounded-lg border border-white/8 bg-white/[.02] p-2"><div className="flex justify-between gap-2"><p className="text-[9px] font-black">{name}</p><MockStatus tone="pink">{total}</MockStatus></div><div className="mt-2 h-1 overflow-hidden rounded-full bg-white/8"><div className="h-full bg-next-cyan" style={{ width: progress }} /></div><p className="mt-1 text-[8px] text-next-cyan">Abrir grupo de entregáveis</p></div>)}</div> : <p className="mt-8 text-center text-[9px] text-white/20">Sem itens nesta etapa</p>}</div>)}
              </div>
            </OSMockShell>
          </div>
        </div>
      </section>

      <section className="border-y border-white/8 bg-white/[.014] px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <Eyebrow cyan>Drive + equipe conectada</Eyebrow>
            <h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">Campo e estúdio, conectados.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/48">O material sai da captação e entra no fluxo certo. Sem link perdido, sem pasta improvisada e sem esperar alguém repassar arquivo.</p>
          </div>

          <div className="mt-10 grid gap-3 sm:grid-cols-5">
            {['Captação','Upload','Seleção','Edição','Entrega'].map((item,index) => <div key={item} className="relative rounded-2xl border border-white/9 bg-white/[.022] p-4 text-center"><p className="text-[9px] font-black uppercase tracking-[.16em] text-white/25">0{index+1}</p><p className="mt-2 text-sm font-black">{item}</p>{index < 4 ? <ArrowRight className="absolute -right-3 top-1/2 z-10 hidden h-5 w-5 -translate-y-1/2 text-next-cyan/45 sm:block" /> : null}</div>)}
          </div>

          <div className="mt-10 grid items-center gap-8 lg:grid-cols-[.9fr_1.1fr]">
            <div className="space-y-4">
              <div className="rounded-3xl border border-next-pink/18 bg-next-pink/[.035] p-5 sm:p-6">
                <div className="flex items-center gap-3"><div className="rounded-xl border border-next-pink/18 bg-next-pink/10 p-2.5 text-next-pink"><CloudUpload className="h-5 w-5" /></div><div><p className="text-[9px] font-black uppercase tracking-[.16em] text-next-pink">Cenário real</p><h3 className="mt-1 text-xl font-black">Videomaker no campo. Editor no estúdio.</h3></div></div>
                <p className="mt-4 text-sm leading-7 text-white/48">O videomaker envia o material para o destino certo do cliente. O editor acessa a mesma estrutura e começa sem depender de repasse manual.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <SoftCard icon={UserRoundCog} title="Usuários e responsáveis" text="Delegue captação, edição, atendimento ou financeiro por função." accent="cyan" />
                <SoftCard icon={FolderTree} title="Tudo por cliente" text="Drive, ciclo, tarefas e entregáveis ficam centralizados." />
              </div>
            </div>

            <BrowserFrame title="Google Drive · estrutura automática" accent="cyan">
              <div className="space-y-2 text-xs">
                <div className="rounded-xl border border-next-cyan/15 bg-next-cyan/[.035] px-3 py-2.5 font-black">Cliente Alpha</div>
                <div className="ml-3 space-y-2 border-l border-white/10 pl-3 sm:ml-4 sm:pl-4">
                  <div className="rounded-xl border border-white/8 bg-white/[.02] px-3 py-2.5"><span className="font-black text-next-pink">01_ATIVOS_FIXOS</span><p className="mt-1 text-[10px] text-white/34">Logotipos e arquivos fixos do cliente</p></div>
                  <div className="rounded-xl border border-white/8 bg-white/[.02] px-3 py-2.5"><span className="font-black">2026 / Agosto</span><div className="ml-2 mt-2 space-y-1.5 text-[10px] text-white/47 sm:ml-3"><p>↳ <strong className="text-white/75">01_ROTEIROS</strong> · salvos pela automação</p><p>↳ <strong className="text-white/75">02_BRUTOS</strong> · fotos e vídeos da captação</p><p>↳ <strong className="text-white/75">03_PROJETOS</strong> · seleção para edição</p><p>↳ <strong className="text-white/75">04_ENTREGAVEIS</strong> · arquivos finalizados</p></div></div>
                </div>
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-green-400/15 bg-green-400/[.035] px-3 py-2.5 text-[10px] font-semibold text-green-300"><Check className="h-3.5 w-3.5" />Estrutura acessível pelo Next OS</div>
              </div>
            </BrowserFrame>
          </div>
        </div>
      </section>

      <section id="ia" className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <Eyebrow>A IA no trabalho real</Eyebrow>
            <h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">A IA não é enfeite. Ela acelera sua operação.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/48">Ela entra onde você perde tempo pensando, montando, procurando e conferindo.</p>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            <SoftCard icon={WandSparkles} title="Propostas com IA" text="Estrutura comercial e PDF sem começar do zero." />
            <SoftCard icon={Video} title="Roteiros com IA" text="Gancho, fala, takes, cenas e CTA para chegar pronto à gravação." accent="cyan" />
            <SoftCard icon={Bot} title="Central IA" text="No Business, consulte prioridades, atrasos, riscos e gargalos." />
            <SoftCard icon={FileText} title="Relatórios em PDF" text="Peça o relatório e gere o documento para baixar." accent="cyan" />
            <SoftCard icon={Zap} title="Ajustes guiados" text="A IA ajuda a operar o sistema mantendo confirmação humana." />
          </div>

          <div className="mt-10 grid items-center gap-8 lg:grid-cols-[1.12fr_.88fr]">
            <BrowserFrame title="Central IA · Business" accent="pink">
              <div className="space-y-3">
                <div className="ml-auto max-w-[84%] rounded-2xl bg-next-pink/15 p-3 text-xs leading-5 text-white/75">O que está atrasado e o que eu preciso priorizar hoje?</div>
                <div className="max-w-[94%] rounded-2xl border border-white/10 bg-white/[.025] p-4">
                  <div className="space-y-2 text-xs leading-5 text-white/62"><p><strong className="text-white">Prioridade 1:</strong> Cliente Alpha tem 3 entregáveis sem responsável.</p><p><strong className="text-white">Prioridade 2:</strong> gravação do Cliente Beta está atrasada.</p><p><strong className="text-white">Risco:</strong> 2 contas vencidas precisam de atenção.</p></div>
                  <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-next-pink/20 bg-next-pink/[.05] px-2.5 py-1.5 text-[10px] font-semibold text-next-pink"><FileText className="h-3 w-3" />Gerar relatório em PDF</div>
                </div>
              </div>
            </BrowserFrame>
            <div className="max-w-xl">
              <Eyebrow cyan>Converse com a operação</Eyebrow>
              <h3 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Em vez de abrir módulo por módulo, pergunte.</h3>
              <p className="mt-4 text-sm leading-7 text-white/48">O Business transforma a Central IA em um ponto de leitura da sua operação para ajudar a decidir o que fazer primeiro.</p>
              <div className="mt-6"><CTA onClick={() => goTo("planos")}>Comparar os planos</CTA></div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-white/8 bg-white/[.014] px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><Eyebrow cyan>Business · financeiro completo</Eyebrow><h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">Do caixa à rentabilidade</h2><p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/48">A mesma lógica visual do sistema aparece na gestão financeira: números objetivos, contexto e leitura rápida.</p></div>
          <div className="mt-10 grid gap-5 lg:grid-cols-12">
            <OSMockShell title="Contas a receber" subtitle="valores de contratos, projetos e lançamentos" accent="pink" className="lg:col-span-7">
              <div className="grid grid-cols-2 gap-2"><MockMetric label="A receber" value="R$ 2.460,00" tone="cyan" /><MockMetric label="Vencido" value="R$ 1.680,00" tone="yellow" /></div>
              <div className="mt-3 overflow-hidden rounded-xl border border-white/8"><div className="grid grid-cols-[1.5fr_.55fr_.65fr_.55fr] gap-2 border-b border-white/8 bg-white/[.025] px-3 py-2 text-[8px] font-black uppercase text-white/28"><span>Lançamento</span><span>Valor</span><span>Vencimento</span><span>Status</span></div>{[['CTR-20260817 · mensalidade 03/03','R$ 645,00','01/08/2026','Atrasado'],['CTR-20260815 · mensalidade 05/06','R$ 195,00','01/09/2026','Pendente'],['CTR-20260815 · mensalidade 06/06','R$ 195,00','01/10/2026','Pendente']].map(([label,value,date,status]) => <div key={`${label}-${date}`} className="grid grid-cols-[1.5fr_.55fr_.65fr_.55fr] items-center gap-2 border-b border-white/6 px-3 py-2.5 text-[9px] last:border-0"><span className="truncate font-semibold text-white/70">{label}</span><span className="font-black">{value}</span><span className="text-white/38">{date}</span><MockStatus tone={status === 'Atrasado' ? 'yellow' : 'cyan'}>{status}</MockStatus></div>)}</div>
            </OSMockShell>

            <OSMockShell title="Rentabilidade" subtitle="por cliente · projeto · ciclo" accent="cyan" className="lg:col-span-5">
              <div className="grid grid-cols-2 gap-2"><MockMetric label="Receitas" value="R$ 3.360" tone="green" /><MockMetric label="Custos" value="R$ 1.680" tone="yellow" /><MockMetric label="Resultado" value="R$ 1.680" tone="green" /><MockMetric label="Margem" value="50,0%" tone="cyan" /></div>
              <div className="mt-3 space-y-2">{[['Gilielton Sousa Silva','R$ 2.580','R$ 1.290','50%'],['Dagilla Lopes','R$ 780','R$ 390','50%']].map(([name,revenue,result,margin]) => <div key={name} className="grid grid-cols-[1fr_auto_auto] items-center gap-2 rounded-xl border border-white/8 bg-white/[.018] p-3"><div><p className="text-[10px] font-black">{name}</p><p className="mt-1 text-[8px] text-white/28">Receita {revenue}</p></div><p className="text-[9px] font-black text-green-300">{result}</p><MockStatus>{margin}</MockStatus></div>)}</div>
            </OSMockShell>

            <OSMockShell title="DRE gerencial" subtitle="receita · despesas · resultado do período" className="lg:col-span-7">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><MockMetric label="Receita líquida" value="R$ 3.360" /><MockMetric label="Lucro bruto" value="R$ 3.360" /><MockMetric label="Lucro / prejuízo" value="R$ 1.680" tone="green" /><MockMetric label="Margem líquida" value="50,0%" tone="cyan" /></div><div className="mt-3 space-y-1.5 text-[9px]">{[['Receita bruta','R$ 3.360,00'],['(-) Despesas operacionais','- R$ 1.680,00'],['(=) Resultado operacional','R$ 1.680,00'],['(=) Lucro / prejuízo do período','R$ 1.680,00']].map(([label,value],index) => <div key={label} className={`flex items-center justify-between rounded-lg border px-3 py-2 ${index === 1 ? 'border-red-400/10 bg-red-400/[.025]' : 'border-white/7 bg-white/[.015]'}`}><span className={index >= 2 ? 'font-black text-white/75' : 'text-white/46'}>{label}</span><span className={`font-black ${index === 1 ? 'text-red-300' : index >= 2 ? 'text-green-300' : ''}`}>{value}</span></div>)}</div>
            </OSMockShell>

            <OSMockShell title="Balanço patrimonial" subtitle="visão gerencial do ativo e passivo" accent="cyan" className="lg:col-span-5">
              <div className="grid grid-cols-2 gap-2"><MockMetric label="Ativo" value="R$ 4.140" tone="cyan" /><MockMetric label="Passivo" value="R$ 0,00" /><MockMetric label="Contas a receber" value="R$ 2.460" /><MockMetric label="Caixa" value="R$ 1.680" tone="green" /></div><div className="mt-3 rounded-xl border border-next-cyan/15 bg-next-cyan/[.035] p-3"><p className="text-[9px] uppercase tracking-wide text-white/30">Patrimônio líquido gerencial</p><p className="mt-1 text-xl font-black text-next-cyan">R$ 4.140,00</p></div>
            </OSMockShell>
          </div>
        </div>
      </section>

      <section className="px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="grid items-center gap-9 lg:grid-cols-2">
            <div className="max-w-xl">
              <Eyebrow cyan>Business · Portal do Cliente</Eyebrow>
              <h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">Seu cliente para de perguntar. Ele passa a acompanhar.</h2>
              <p className="mt-4 text-sm leading-7 text-white/48">Você envia o link pelo WhatsApp. O cliente acompanha andamento, agenda, publicações, entregáveis, pasta do mês e financeiro do ciclo.</p>
              <div className="mt-6 grid grid-cols-2 gap-2 text-[11px] text-white/55 sm:grid-cols-3">{['Andamento','Agenda','Publicações','Entregáveis','Arquivos finais','Financeiro'].map((item) => <span key={item} className="rounded-xl border border-white/9 bg-white/[.022] px-3 py-2.5">{item}</span>)}</div>
              <p className="mt-5 text-sm font-black text-white/78">Mais transparência para o cliente. Menos cobrança manual para você.</p>
            </div>
            <BrowserFrame title="Portal Cliente" accent="cyan">
              <div className="space-y-3">
                <div className="flex items-center justify-between"><div><p className="text-[9px] uppercase text-white/28">Ciclo agosto</p><p className="mt-1 font-black">Cliente Alpha</p></div><span className="rounded-full border border-next-cyan/20 bg-next-cyan/10 px-2.5 py-1 text-[9px] font-black text-next-cyan">71%</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-white/8"><div className="h-full w-[71%] rounded-full bg-gradient-to-r from-next-pink to-next-cyan" /></div>
                <div className="grid grid-cols-3 gap-2">{[['Tarefas','5/7'],['Entregáveis','9/12'],['Agenda','3 eventos']].map(([a,b]) => <div key={a} className="rounded-xl border border-white/8 bg-white/[.018] p-3"><p className="text-[8px] text-white/28 sm:text-[9px]">{a}</p><p className="mt-1 text-[11px] font-black sm:text-xs">{b}</p></div>)}</div>
                <div className="rounded-xl border border-white/8 bg-white/[.018] p-3"><p className="text-[9px] uppercase tracking-wide text-white/28">Pasta do mês</p><p className="mt-1 text-xs font-semibold text-white/65">04_ENTREGAVEIS · arquivos finais</p></div>
                <button className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-500/90 px-3 py-2.5 text-xs font-black text-black"><Send className="h-3.5 w-3.5" />Compartilhar no WhatsApp</button>
              </div>
            </BrowserFrame>
          </div>
        </div>
      </section>

      <section className="px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><Eyebrow>Para quem é</Eyebrow><h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">Feito para quem vende e entrega.</h2></div>
          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[['Agências','Clientes, contratos, ciclos, entregáveis e financeiro.'],['Videomakers e filmmakers','Roteiros, gravações, edições, calendário e entregas.'],['Designers','Projetos, tarefas, aprovações e entregáveis individuais.'],['Desenvolvedores','Clientes, propostas, contratos, projetos e acompanhamento.'],['Freelancers','Organização comercial e operacional sem depender de planilhas.'],['Equipes criativas','Responsáveis, agenda, prioridades e visão da operação.']].map(([title,text],index) => <div key={title} className="rounded-3xl border border-white/9 bg-white/[.022] p-5 transition hover:border-white/15 hover:bg-white/[.035] sm:p-6"><div className={`mb-4 h-1 w-10 rounded-full ${index % 2 === 0 ? 'bg-next-pink' : 'bg-next-cyan'}`} /><p className="font-black">{title}</p><p className="mt-2 text-sm leading-6 text-white/43">{text}</p></div>)}</div>
        </div>
      </section>

      <section id="planos" className="scroll-mt-24 border-y border-white/8 bg-[#080808] px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 text-center"><Eyebrow cyan>Planos</Eyebrow><h2 className="mt-3 text-balance text-3xl font-black tracking-tight sm:text-5xl">Escolha seu plano.</h2><p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/46">Comece organizando o fluxo no Start ou leve a gestão para um nível completo com o Business.</p></div>
          <div className="grid items-stretch gap-5 lg:grid-cols-2">
            {Object.entries(PLANS).map(([key,plan]) => (
              <article key={key} className={`relative flex h-full flex-col overflow-hidden rounded-[2rem] border p-6 transition sm:p-8 ${plan.featured ? 'border-next-pink/45 bg-[linear-gradient(180deg,rgba(236,36,187,.075),rgba(255,255,255,.015))] shadow-[0_25px_80px_rgba(236,36,187,.10)]' : 'border-white/10 bg-white/[.022]'}`}>
                {plan.featured ? <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-next-pink to-transparent" /> : null}
                <div className="flex items-start justify-between gap-4">
                  <div><p className={`text-[10px] font-black uppercase tracking-[.18em] ${plan.featured ? 'text-next-pink' : 'text-next-cyan'}`}>{plan.kicker}</p><h3 className="mt-2 text-3xl font-black">{plan.name}</h3></div>
                  {plan.featured ? <span className="rounded-full border border-next-pink/25 bg-next-pink/10 px-3 py-1 text-[9px] font-black uppercase tracking-wide text-next-pink">Mais completo</span> : <span className="rounded-full border border-white/10 bg-white/[.03] px-3 py-1 text-[9px] font-black uppercase tracking-wide text-white/45">Comece aqui</span>}
                </div>
                <p className="mt-4 min-h-12 text-sm leading-6 text-white/50">{plan.description}</p>
                <div className="mt-7 flex items-end gap-2"><span className="text-4xl font-black tracking-tight sm:text-5xl">{money(plan.monthly)}</span><span className="pb-1.5 text-sm text-white/38">/mês</span></div>
                <div className="mt-7 flex-1 space-y-3 border-t border-white/10 pt-6">{plan.features.map((feature) => <div key={feature} className="flex items-start gap-2.5 text-sm text-white/72"><span className={`mt-0.5 inline-flex rounded-full border p-0.5 ${plan.featured ? 'border-next-pink/25 text-next-pink' : 'border-next-cyan/25 text-next-cyan'}`}><Check className="h-3 w-3" /></span><span>{feature}</span></div>)}</div>
                <button onClick={() => setSelectedPlan(key)} className={`mt-8 w-full rounded-2xl px-4 py-3.5 text-sm font-black transition duration-300 ${plan.featured ? 'bg-next-pink text-white shadow-[0_14px_38px_rgba(236,36,187,.18)] hover:brightness-110' : 'bg-white text-black hover:bg-white/90'}`}>Assinar {plan.name}</button>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="faq" className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <div className="text-center"><Eyebrow>FAQ</Eyebrow><h2 className="mt-3 text-3xl font-black tracking-tight sm:text-5xl">Perguntas frequentes</h2><p className="mt-3 text-sm text-white/42">Respostas diretas para o que costuma gerar dúvida antes de começar.</p></div>
          <div className="mt-9 space-y-2.5">
            {FAQS.map(([question,answer],index) => {
              const open = openFaq === index;
              return <div key={question} className={`overflow-hidden rounded-2xl border transition ${open ? 'border-white/15 bg-white/[.035]' : 'border-white/8 bg-white/[.018] hover:border-white/12'}`}><button type="button" onClick={() => setOpenFaq(open ? null : index)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left sm:px-6 sm:py-5"><span className="text-sm font-black sm:text-base">{question}</span><ChevronDown className={`h-5 w-5 shrink-0 text-white/32 transition duration-300 ${open ? 'rotate-180 text-next-cyan' : ''}`} /></button><div className={`grid transition-all duration-300 ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}><div className="overflow-hidden"><p className="px-5 pb-5 text-sm leading-6 text-white/46 sm:px-6">{answer}</p></div></div></div>;
            })}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden border-t border-white/8 px-5 py-20 sm:px-8 sm:py-28">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_40%,rgba(236,36,187,.18),transparent_34%),radial-gradient(circle_at_75%_40%,rgba(34,211,238,.14),transparent_34%)]" />
        <div className="relative mx-auto max-w-4xl text-center">
          <PlayCircle className="mx-auto h-8 w-8 text-next-pink" />
          <h2 className="mt-5 text-balance text-4xl font-black tracking-[-.03em] sm:text-6xl">Sua operação precisa de sistema.</h2>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-white/52">Organize clientes, contratos, produção, agenda, entregáveis, financeiro e IA em um só fluxo.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><CTA onClick={() => goTo("planos")}>Escolher meu plano</CTA><CTA secondary onClick={() => goTo("automacoes")}>Rever como funciona</CTA></div>
          <div className="mt-8 inline-flex items-center gap-2 rounded-full border border-white/8 bg-white/[.02] px-3 py-1.5 text-[11px] text-white/38"><ShieldCheck className="h-4 w-4 text-next-cyan" />Checkout processado pelo Stripe</div>
        </div>
      </section>

      <footer className="border-t border-white/8 px-5 py-8 sm:px-8"><div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 text-xs text-white/32 sm:flex-row"><NextOSWordmark compact /><span>Gestão, IA e automação para quem vende e entrega projetos.</span></div></footer>

      {selectedPlan ? (
        <div className="fixed inset-0 z-[120] overflow-y-auto bg-black/82 p-4 backdrop-blur-md" onClick={() => !loading && setSelectedPlan(null)}>
          <div className="mx-auto my-8 w-full max-w-lg rounded-[1.75rem] border border-white/10 bg-[#0a0a0a] p-6 shadow-[0_35px_120px_rgba(0,0,0,.6)] sm:p-8" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-[10px] font-black uppercase tracking-[.18em] text-next-pink">Assinar Next OS</p><h2 className="mt-2 text-2xl font-black">Plano {PLANS[selectedPlan].name}</h2><p className="mt-1 text-sm leading-6 text-white/46">Mensalidade de {money(PLANS[selectedPlan].monthly)}/mês. Os detalhes do primeiro pagamento aparecem no Stripe.</p></div>
              <button type="button" disabled={loading} onClick={() => setSelectedPlan(null)} className="rounded-xl border border-white/10 bg-white/[.025] p-2 text-white/45 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={beginCheckout} className="mt-6 space-y-4">
              <label className="block text-xs font-semibold text-white/55">Nome da empresa<input required minLength={2} value={form.empresaNome} onChange={(e) => setForm((old) => ({ ...old, empresaNome: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.045] px-4 py-3 text-sm text-white outline-none transition focus:border-next-pink/50" placeholder="Ex.: Studio Aurora" /></label>
              <label className="block text-xs font-semibold text-white/55">Seu nome<input required minLength={2} value={form.adminNome} onChange={(e) => setForm((old) => ({ ...old, adminNome: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.045] px-4 py-3 text-sm text-white outline-none transition focus:border-next-pink/50" placeholder="Responsável pela conta" /></label>
              <label className="block text-xs font-semibold text-white/55">E-mail do administrador<input required type="email" value={form.adminEmail} onChange={(e) => setForm((old) => ({ ...old, adminEmail: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.045] px-4 py-3 text-sm text-white outline-none transition focus:border-next-pink/50" placeholder="voce@empresa.com.br" /></label>
              {error ? <div className="rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2 text-xs text-red-200">{error}</div> : null}
              <button disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-next-pink px-4 py-3.5 text-sm font-black shadow-[0_14px_38px_rgba(236,36,187,.18)] disabled:opacity-60">{loading ? <><Loader2 className="h-4 w-4 animate-spin" />Abrindo pagamento...</> : "Continuar para pagamento"}</button>
              <p className="text-center text-[11px] leading-5 text-white/32">Você será redirecionado para o checkout seguro do Stripe.</p>
            </form>
          </div>
        </div>
      ) : null}
    </main>
  );
}
