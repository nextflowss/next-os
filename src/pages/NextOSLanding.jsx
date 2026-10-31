import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  FileCheck2,
  FileText,
  FolderTree,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
  UserRoundCog,
  Video,
  WalletCards,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { NEXT_OS_ICON, NEXT_OS_WORDMARK } from "@/lib/next-os-brand-assets";

const PLANS = {
  start: {
    name: "Start",
    monthly: 127,
    setup: 690,
    kicker: "Para sair do improviso",
    description: "Organize venda, produção e financeiro básico com IA, calendário editorial e publicação social.",
    features: [
      "CRM de clientes",
      "Propostas personalizadas com IA",
      "Contratos em PDF",
      "Projetos, ciclos, tarefas e agenda",
      "Briefing direto pelo WhatsApp",
      "Entregáveis + calendário editorial",
      "Roteiros de gravação com IA",
      "Publicação no Facebook e Instagram",
      "600 Créditos de IA por mês",
      "Drive automatizado por cliente",
      "Contas a receber e pagar",
      "Até 2 usuários",
    ],
  },
  business: {
    name: "Business",
    monthly: 297,
    setup: 1290,
    kicker: "Para comandar a operação",
    featured: true,
    description: "Tudo do Start + Central IA, MCP, Portal do Cliente e financeiro completo.",
    features: [
      "Tudo do plano Start",
      "Central de Inteligência Artificial",
      "1,5k Créditos de IA por mês",
      "MCP para conectar o Next OS ao ChatGPT",
      "Leitura de prioridades, atrasos e riscos",
      "Relatórios gerados em PDF",
      "Caixa, DRE, rentabilidade e patrimônio",
      "Portal do Cliente com aprovação e ajustes",
      "Publicação no Facebook e Instagram",
      "Até 5 usuários",
    ],
  },
  pro: {
    name: "Pro",
    monthly: 597,
    setup: 1990,
    kicker: "Para operações em escala",
    description: "Tudo do Business com mais equipe, mais IA e automações avançadas.",
    features: [
      "Tudo do plano Business",
      "Até 15 usuários",
      "5k Créditos de IA por mês",
      "MCP para conectar o Next OS ao ChatGPT",
      "Publicação no Facebook e Instagram",
      "Automações e integrações avançadas",
    ],
  },
  pro_max: {
    name: "Pro Max",
    monthly: 997,
    setup: 2990,
    kicker: "Para operações maiores",
    description: "Maior capacidade do Next OS para equipes amplas e uso intenso de IA.",
    features: [
      "Tudo do plano Pro",
      "Até 30 usuários",
      "10k Créditos de IA por mês",
      "MCP para conectar o Next OS ao ChatGPT",
      "Maior capacidade operacional",
      "Automações e integrações avançadas",
    ],
  },
};

const FAQS = [
  ["O Next OS é só para agências?", "Não. Ele atende negócios que vendem e entregam projetos ou produção criativa: agências, videomakers, filmmakers, designers, desenvolvedores, freelancers e equipes de conteúdo."],
  ["O que a IA realmente faz?", "A IA do Next OS atende propostas, roteiros e assistências operacionais. A franquia mensal é de 600 créditos no Start, 1,5k no Business, 5k no Pro e 10k no Pro Max."],
  ["Posso conectar minha própria API de IA?", "Não é necessário. A IA do Next OS usa a infraestrutura da própria plataforma. A partir do Business, o MCP permite usar o seu ChatGPT conectado ao Next OS sem expor chaves de API no navegador."],
  ["Contrato, financeiro e projeto ficam conectados?", "Sim. O fluxo reaproveita os dados cadastrados e reduz etapas manuais entre venda, contrato, financeiro e execução."],
  ["O Next OS publica nas redes sociais?", "A publicação no Facebook e Instagram faz parte dos quatro planos. A implantação começa pela integração oficial com o ecossistema Meta."],
  ["Posso usar o WhatsApp no processo?", "Sim. O fluxo está sendo preparado para notificações e envio do Portal do Cliente pelo WhatsApp, incluindo avisos de conteúdo aguardando aprovação."],
  ["Como funciona o Google Drive?", "Cada cliente pode ter uma estrutura organizada por ativos fixos e competência, com roteiros, material bruto, seleção para edição e entregáveis finais centralizados no Next OS."],
  ["Posso dividir o trabalho entre videomaker e editor?", "Sim. Você cria usuários, define responsáveis e mantém tarefas, arquivos e etapas vinculados ao mesmo cliente e ciclo."],
  ["O cliente entra no meu sistema?", "Não. O Portal do Cliente usa um link próprio para acompanhar o ciclo e, quando um material estiver aguardando aprovação, o cliente pode aprovar ou solicitar ajuste sem acessar o ambiente interno."],
  ["O pagamento é seguro?", "Sim. O checkout e o processamento do pagamento são realizados pelo Stripe."],
];

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

function scrollToSection(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function Wordmark({ compact = false }) {
  return (
    <img
      src={NEXT_OS_WORDMARK}
      alt="Next OS"
      className={`${compact ? "h-6 sm:h-7" : "h-7 sm:h-8"} w-auto object-contain`}
    />
  );
}

function PrimaryButton({ children, onClick, secondary = false, className = "" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${secondary ? "border border-white/12 bg-white/[.035] text-white/80 hover:bg-white/[.07]" : "bg-white text-black shadow-[0_20px_70px_rgba(255,255,255,.12)] hover:-translate-y-0.5"} inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-black transition duration-300 ${className}`}
    >
      {children}
      {!secondary && <ArrowRight className="h-4 w-4" />}
    </button>
  );
}

function Kicker({ children, cyan = false }) {
  return <p className={`text-[10px] font-black uppercase tracking-[.24em] sm:text-[11px] ${cyan ? "text-next-cyan" : "text-next-pink"}`}>{children}</p>;
}

function StatusPill({ children, tone = "cyan" }) {
  const styles = {
    cyan: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
    pink: "border-next-pink/20 bg-next-pink/10 text-next-pink",
    green: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
    amber: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  };
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[8px] font-bold sm:text-[9px] ${styles[tone]}`}>{children}</span>;
}

function Metric({ label, value, tone = "white" }) {
  const tones = {
    white: "text-white",
    cyan: "text-next-cyan",
    pink: "text-next-pink",
    green: "text-emerald-300",
    amber: "text-amber-300",
  };
  return (
    <div className="rounded-xl border border-white/8 bg-white/[.025] px-3 py-2.5">
      <p className="text-[8px] uppercase tracking-wide text-white/28 sm:text-[9px]">{label}</p>
      <p className={`mt-1 text-sm font-black sm:text-base ${tones[tone]}`}>{value}</p>
    </div>
  );
}

function ProductWindow({ title, subtitle, children, className = "" }) {
  return (
    <div className={`overflow-hidden rounded-[1.7rem] border border-white/10 bg-[#090909] shadow-[0_40px_120px_rgba(0,0,0,.55)] ${className}`}>
      <div className="flex items-center justify-between border-b border-white/8 bg-white/[.02] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-red-400/55" />
          <span className="h-2 w-2 rounded-full bg-amber-300/55" />
          <span className="h-2 w-2 rounded-full bg-emerald-400/55" />
        </div>
        <div className="min-w-0 text-right">
          <p className="text-[9px] font-black uppercase tracking-[.17em] text-next-cyan">{title}</p>
          {subtitle ? <p className="mt-0.5 truncate text-[8px] text-white/25 sm:text-[9px]">{subtitle}</p> : null}
        </div>
      </div>
      <div className="p-3 sm:p-4">{children}</div>
    </div>
  );
}

function HeroProduct() {
  return (
    <div className="relative mx-auto mt-12 max-w-6xl lg:mt-16">
      <div className="pointer-events-none absolute inset-x-[12%] top-10 h-72 rounded-full bg-next-pink/20 blur-[100px]" />
      <div className="pointer-events-none absolute inset-x-[35%] top-20 h-72 rounded-full bg-next-cyan/15 blur-[100px]" />

      <div className="relative rounded-[2rem] border border-white/12 bg-gradient-to-b from-white/[.055] to-white/[.015] p-2 shadow-[0_50px_160px_rgba(0,0,0,.62)] sm:p-3">
        <ProductWindow title="Visão da operação" subtitle="Next OS · hoje">
          <div className="grid gap-3 lg:grid-cols-[1.2fr_.8fr]">
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Metric label="Clientes ativos" value="18" tone="cyan" />
                <Metric label="Tarefas hoje" value="12" tone="pink" />
                <Metric label="Receber" value="R$ 8.420" tone="green" />
              </div>
              <div className="rounded-2xl border border-white/8 bg-white/[.018] p-3 sm:p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[9px] uppercase tracking-[.15em] text-white/28">Ciclo em andamento</p>
                    <p className="mt-1 text-xs font-black sm:text-sm">Studio Aurora · agosto</p>
                  </div>
                  <StatusPill tone="amber">atenção</StatusPill>
                </div>
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full w-[72%] rounded-full bg-gradient-to-r from-next-pink via-violet-500 to-next-cyan" /></div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-[9px]">
                  <div className="rounded-lg border border-white/8 p-2"><span className="text-white/28">Tarefas</span><p className="mt-1 font-black">7/10</p></div>
                  <div className="rounded-lg border border-white/8 p-2"><span className="text-white/28">Entregáveis</span><p className="mt-1 font-black">9/12</p></div>
                  <div className="rounded-lg border border-white/8 p-2"><span className="text-white/28">Prazo</span><p className="mt-1 font-black">31/08</p></div>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-xl border border-next-pink/15 bg-next-pink/[.04] p-3"><p className="text-[9px] uppercase tracking-wide text-next-pink">Próxima ação</p><p className="mt-1 text-[10px] font-bold text-white/75 sm:text-xs">Aprovar 3 entregáveis para publicação</p></div>
                <div className="rounded-xl border border-next-cyan/15 bg-next-cyan/[.04] p-3"><p className="text-[9px] uppercase tracking-wide text-next-cyan">Drive</p><p className="mt-1 text-[10px] font-bold text-white/75 sm:text-xs">Material bruto recebido e organizado</p></div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/8 bg-[#060606] p-3 sm:p-4">
              <div className="flex items-center gap-2"><div className="rounded-xl border border-next-pink/18 bg-next-pink/10 p-2 text-next-pink"><Bot className="h-4 w-4" /></div><div><p className="text-[9px] uppercase tracking-wide text-white/25">Central IA</p><p className="text-xs font-black">O que precisa da minha atenção?</p></div></div>
              <div className="mt-4 space-y-2.5">
                <div className="ml-auto max-w-[88%] rounded-xl bg-next-pink/15 px-3 py-2 text-[9px] leading-4 text-white/70 sm:text-[10px]">Me diga o que devo priorizar hoje.</div>
                <div className="rounded-xl border border-white/8 bg-white/[.025] p-3 text-[9px] leading-4 text-white/55 sm:text-[10px]">
                  <p><strong className="text-white">1.</strong> 3 entregáveis aguardam aprovação.</p>
                  <p className="mt-1"><strong className="text-white">2.</strong> Uma gravação precisa ser reagendada.</p>
                  <p className="mt-1"><strong className="text-white">3.</strong> Há 2 cobranças vencidas.</p>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-next-cyan/15 bg-next-cyan/[.04] px-2.5 py-1.5 text-[8px] font-bold text-next-cyan"><FileText className="h-3 w-3" />Gerar relatório em PDF</div>
              </div>
            </div>
          </div>
        </ProductWindow>
      </div>

      <div className="absolute -bottom-8 left-3 hidden w-[38%] rotate-[-2deg] lg:block">
        <div className="rounded-2xl border border-white/10 bg-[#0b0b0b] p-3 shadow-2xl">
          <div className="flex items-center justify-between"><p className="text-[9px] font-black text-white/65">Contrato CTR-20260828</p><StatusPill tone="green">ativo</StatusPill></div>
          <p className="mt-2 text-[9px] text-white/30">Financeiro e ciclo gerados automaticamente.</p>
        </div>
      </div>
      <div className="absolute -right-4 -top-6 hidden w-[30%] rotate-[2deg] lg:block">
        <div className="rounded-2xl border border-next-pink/18 bg-[#0b0b0b] p-3 shadow-2xl">
          <div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-next-pink" /><p className="text-[9px] font-black">Proposta pronta com IA</p></div>
          <p className="mt-2 text-[9px] text-white/30">Cliente, escopo e valores conectados ao CRM.</p>
        </div>
      </div>
    </div>
  );
}

function FeatureScene({ eyebrow, title, text, children, reverse = false }) {
  return (
    <div className={`grid items-center gap-10 lg:grid-cols-2 lg:gap-16 ${reverse ? "lg:[&>*:first-child]:order-2" : ""}`}>
      <div className="max-w-xl">
        <Kicker cyan={reverse}>{eyebrow}</Kicker>
        <h3 className="mt-3 text-3xl font-black tracking-[-.035em] sm:text-5xl">{title}</h3>
        <p className="mt-5 max-w-lg text-sm leading-7 text-white/48 sm:text-base">{text}</p>
      </div>
      <div>{children}</div>
    </div>
  );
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
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex items-center" aria-label="Voltar ao topo"><Wordmark /></button>
          <nav className="hidden items-center gap-7 text-sm text-white/48 lg:flex">
            <button onClick={() => goTo("fluxo")} className="transition hover:text-white">Como funciona</button>
            <button onClick={() => goTo("produto")} className="transition hover:text-white">Produto</button>
            <button onClick={() => goTo("planos")} className="transition hover:text-white">Planos</button>
            <button onClick={() => goTo("planos")} className="rounded-xl bg-white px-4 py-2.5 font-black text-black transition hover:bg-white/90">Começar</button>
          </nav>
          <button type="button" onClick={() => setMenuOpen((value) => !value)} className="rounded-xl border border-white/10 bg-white/[.025] p-2 text-white/75 lg:hidden" aria-label="Abrir menu">{menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
        </div>
        {menuOpen ? (
          <div className="border-t border-white/8 bg-[#080808]/98 px-5 py-4 lg:hidden">
            {[['fluxo','Como funciona'],['produto','Produto'],['planos','Planos']].map(([id,label]) => <button key={id} onClick={() => goTo(id)} className="block w-full rounded-xl px-3 py-3 text-left text-sm text-white/70 hover:bg-white/[.04]">{label}</button>)}
            <button onClick={() => goTo("planos")} className="mt-2 w-full rounded-xl bg-white px-4 py-3 text-sm font-black text-black">Começar</button>
          </div>
        ) : null}
      </header>

      <section className="relative overflow-hidden px-5 pb-24 pt-16 sm:px-8 sm:pb-32 sm:pt-24 lg:pt-28">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(236,36,187,.17),transparent_30%),radial-gradient(circle_at_80%_30%,rgba(34,211,238,.09),transparent_25%)]" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent" />
        <div className="relative mx-auto max-w-7xl text-center">
          <div className="relative mx-auto mb-6 flex h-20 w-20 items-center justify-center sm:h-24 sm:w-24">
            <div className="absolute inset-0 rounded-full bg-next-pink/20 blur-2xl" />
            <img src={NEXT_OS_ICON} alt="Símbolo Next OS" className="relative h-full w-full object-contain drop-shadow-[0_18px_38px_rgba(236,36,187,.18)]" />
          </div>
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.035] px-3 py-1.5 text-[10px] font-bold text-white/55 sm:text-[11px]"><Zap className="h-3.5 w-3.5 text-next-cyan" />Gestão, IA e automação no mesmo fluxo</div>
          <h1 className="mx-auto mt-7 max-w-5xl text-balance text-5xl font-black leading-[.92] tracking-[-.05em] sm:text-7xl lg:text-[6.7rem]">
            Sua operação<br />
            <span className="inline-block px-[0.04em] bg-gradient-to-r from-white via-white to-white/45 bg-clip-text text-transparent">Sem o caos</span>
          </h1>
          <p className="mx-auto mt-7 max-w-2xl text-base leading-7 text-white/52 sm:text-lg sm:leading-8">O Next OS conecta clientes, propostas, contratos, projetos, produção, financeiro, Drive e IA para você parar de administrar o trabalho no improviso.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <PrimaryButton onClick={() => goTo("produto")}>Ver o Next OS em ação</PrimaryButton>
            <PrimaryButton secondary onClick={() => goTo("planos")}>Ver planos</PrimaryButton>
          </div>
          <div className="mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-[11px] text-white/36">
            {['CRM','Contratos','Projetos','Produção','Financeiro','IA'].map((item) => <span key={item} className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-next-cyan" />{item}</span>)}
          </div>
          <HeroProduct />
        </div>
      </section>

      {canceled ? <div className="mx-auto -mt-14 mb-10 max-w-7xl px-5 sm:px-8"><div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">Pagamento cancelado. Nenhuma cobrança foi concluída.</div></div> : null}

      <section className="border-y border-white/8 bg-white/[.012] px-5 py-16 sm:px-8 sm:py-20">
        <div className="mx-auto max-w-6xl text-center">
          <Kicker>O problema</Kicker>
          <h2 className="mx-auto mt-4 max-w-4xl text-balance text-3xl font-black tracking-[-.04em] sm:text-5xl">Seu negócio cresceu. O jeito de organizar o trabalho ficou para trás.</h2>
          <div className="mx-auto mt-10 grid max-w-5xl gap-0 overflow-hidden rounded-[2rem] border border-white/10 md:grid-cols-3">
            {[
              { Icon: MessageCircle, title: "WhatsApp vira sistema", text: "Briefings, aprovações, arquivos e decisões ficam espalhados em conversa." },
              { Icon: FolderTree, title: "Drive vira labirinto", text: "Cada pessoa salva em um lugar e a equipe perde tempo procurando o que já existe." },
              { Icon: CalendarDays, title: "Prazo vive na memória", text: "A operação depende de alguém lembrar quem faz o quê e quando precisa entregar." },
            ].map(({ Icon, title, text }, index) => <div key={title} className={`p-6 text-left sm:p-8 ${index < 2 ? 'border-b border-white/8 md:border-b-0 md:border-r' : ''}`}><Icon className="h-5 w-5 text-next-pink" /><p className="mt-5 text-lg font-black">{title}</p><p className="mt-2 text-sm leading-6 text-white/43">{text}</p></div>)}
          </div>
        </div>
      </section>

      <section id="fluxo" className="scroll-mt-24 px-5 py-20 sm:px-8 sm:py-28">
        <div className="mx-auto max-w-7xl">
          <div className="max-w-3xl">
            <Kicker cyan>Um fluxo. Não oito ferramentas soltas.</Kicker>
            <h2 className="mt-4 text-balance text-4xl font-black tracking-[-.045em] sm:text-6xl">A venda entra<br />A operação continua</h2>
            <p className="mt-5 max-w-2xl text-sm leading-7 text-white/48 sm:text-base">O Next OS reaproveita contexto para que uma etapa alimente a próxima. Menos copiar, colar, procurar e cobrar.</p>
          </div>

          <div className="mt-12 overflow-x-auto pb-3">
            <div className="flex min-w-[980px] items-stretch gap-2">
              {[
                { Icon: Sparkles, label: 'Proposta IA' }, { Icon: UserRoundCog, label: 'Cliente' }, { Icon: FileText, label: 'Contrato' }, { Icon: WalletCards, label: 'Financeiro' }, { Icon: Workflow, label: 'Projeto / ciclo' }, { Icon: CalendarDays, label: 'Tarefas' }, { Icon: Video, label: 'Roteiro' }, { Icon: FileCheck2, label: 'Entregáveis' }, { Icon: Send, label: 'Portal' },
              ].map(({ Icon, label }, index) => <div key={label} className="relative flex min-w-[102px] flex-1 flex-col items-center justify-center rounded-2xl border border-white/9 bg-white/[.022] px-3 py-5 text-center"><div className={`rounded-xl border p-2.5 ${index % 2 === 0 ? 'border-next-pink/18 bg-next-pink/[.06] text-next-pink' : 'border-next-cyan/18 bg-next-cyan/[.06] text-next-cyan'}`}><Icon className="h-4 w-4" /></div><p className="mt-3 text-[10px] font-black text-white/72">{label}</p>{index < 8 ? <ArrowRight className="absolute -right-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-white/18" /> : null}</div>)}
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-next-cyan/15 bg-next-cyan/[.035] px-5 py-4 text-sm font-semibold text-white/65"><span className="text-next-cyan">A diferença:</span> você deixa de operar por lembrança e começa a operar por fluxo.</div>
        </div>
      </section>

      <section id="produto" className="scroll-mt-24 border-y border-white/8 bg-white/[.012] px-5 py-20 sm:px-8 sm:py-28">
        <div className="mx-auto max-w-7xl space-y-24 sm:space-y-32">
          <FeatureScene eyebrow="Comercial conectado" title="Da primeira conversa ao contrato, sem recomeçar do zero." text="Cliente entra no CRM, a proposta usa o contexto já cadastrado, o contrato nasce do que foi vendido e o financeiro continua a mesma história.">
            <ProductWindow title="CRM + Propostas" subtitle="fluxo comercial">
              <div className="grid gap-3 sm:grid-cols-[.9fr_1.1fr]">
                <div className="rounded-xl border border-white/8 bg-white/[.018] p-3">
                  <div className="flex items-center justify-between"><p className="text-[9px] font-black">Clientes</p><StatusPill tone="green">18 ativos</StatusPill></div>
                  <div className="mt-3 space-y-2">{[['Studio Aurora','Ativo'],['Norte Filmes','Lead'],['Estúdio Forma','Ativo']].map(([name,status]) => <div key={name} className="flex items-center justify-between rounded-lg border border-white/7 bg-white/[.018] px-2.5 py-2"><div className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-next-pink/10 text-[9px] font-black text-next-pink">{name[0]}</span><span className="text-[9px] font-bold text-white/65">{name}</span></div><span className="text-[8px] text-white/28">{status}</span></div>)}</div>
                </div>
                <div className="space-y-2">
                  <div className="rounded-xl border border-white/8 bg-white/[.025] p-3 text-[9px] leading-4 text-white/58"><strong className="text-white">Assistente de Propostas IA</strong><br/>Qual cliente vamos atender?</div>
                  <div className="ml-auto max-w-[78%] rounded-xl bg-next-pink px-3 py-2 text-[9px] font-bold">Studio Aurora</div>
                  <div className="rounded-xl border border-white/8 bg-white/[.025] p-3 text-[9px] leading-4 text-white/58">Cliente encontrado. Posso montar a proposta usando os serviços do catálogo e os dados já cadastrados.</div>
                  <div className="flex gap-2"><span className="rounded-lg border border-next-cyan/18 bg-next-cyan/[.05] px-2 py-1 text-[8px] font-bold text-next-cyan">Gerar PDF</span><span className="rounded-lg border border-white/8 px-2 py-1 text-[8px] text-white/40">Criar contrato</span></div>
                </div>
              </div>
            </ProductWindow>
          </FeatureScene>

          <FeatureScene reverse eyebrow="Produção sem ruído" title="Cada entrega sabe onde está, quem faz e o que vem depois." text="Ciclos, tarefas, responsáveis, arquivos e entregáveis ficam conectados ao mesmo cliente. A equipe não precisa perguntar o próximo passo o tempo inteiro.">
            <ProductWindow title="Ciclo de produção" subtitle="tarefas + entregáveis + drive">
              <div className="grid gap-3 sm:grid-cols-[1.05fr_.95fr]">
                <div className="rounded-2xl border border-white/8 bg-white/[.018] p-3">
                  <div className="flex items-start justify-between"><div><p className="text-xs font-black">Ciclo agosto · Studio Aurora</p><p className="mt-1 text-[9px] text-white/30">Responsáveis: João, Douglas e Jacob</p></div><StatusPill tone="amber">72%</StatusPill></div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full w-[72%] bg-gradient-to-r from-next-pink to-next-cyan" /></div>
                  <div className="mt-4 space-y-2">{[['Coletar pauta','Concluído','green'],['Gravar conteúdo','Concluído','green'],['Editar entregáveis','Em andamento','cyan'],['Aprovação do cliente','Pendente','amber']].map(([label,status,tone]) => <div key={label} className="flex items-center justify-between rounded-lg border border-white/7 px-2.5 py-2"><span className="text-[9px] font-semibold text-white/62">{label}</span><StatusPill tone={tone}>{status}</StatusPill></div>)}</div>
                </div>
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2"><Metric label="Tarefas" value="7/10" /><Metric label="Entregáveis" value="9/12" tone="pink" /></div>
                  <div className="rounded-xl border border-white/8 bg-white/[.018] p-3"><p className="text-[9px] uppercase tracking-wide text-white/28">Drive do mês</p><div className="mt-2 space-y-1.5 text-[9px] text-white/55"><p>01_ROTEIROS</p><p>02_ROTEIROS_PRODUCAO</p><p>03_SELECIONADOS</p><p className="font-black text-next-cyan">04_ENTREGAVEIS</p></div></div>
                  <div className="rounded-xl border border-next-pink/15 bg-next-pink/[.035] p-3"><p className="text-[9px] font-black text-next-pink">Próximo passo</p><p className="mt-1 text-[10px] text-white/58">Finalizar 3 peças e enviar para aprovação.</p></div>
                </div>
              </div>
            </ProductWindow>
          </FeatureScene>

          <FeatureScene eyebrow="IA que lê a operação" title="Em vez de abrir módulo por módulo, pergunte." text="No Business, a Central IA ajuda a encontrar atrasos, riscos e prioridades e pode gerar relatórios em PDF para você agir mais rápido.">
            <ProductWindow title="Central IA" subtitle="Business">
              <div className="space-y-3">
                <div className="ml-auto max-w-[82%] rounded-2xl bg-next-pink/15 p-3 text-[10px] leading-5 text-white/75">O que está atrasado e o que eu preciso priorizar hoje?</div>
                <div className="max-w-[95%] rounded-2xl border border-white/10 bg-white/[.025] p-4">
                  <div className="space-y-2 text-[10px] leading-5 text-white/60 sm:text-xs"><p><strong className="text-white">Prioridade 1:</strong> 3 entregáveis estão sem aprovação.</p><p><strong className="text-white">Prioridade 2:</strong> uma gravação precisa ser reagendada.</p><p><strong className="text-white">Risco:</strong> 2 contas vencidas precisam de atenção.</p></div>
                  <div className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-next-pink/20 bg-next-pink/[.05] px-2.5 py-1.5 text-[9px] font-semibold text-next-pink"><FileText className="h-3 w-3" />Gerar relatório em PDF</div>
                </div>
              </div>
            </ProductWindow>
          </FeatureScene>

          <FeatureScene reverse eyebrow="Financeiro + cliente" title="Você vê o negócio. Seu cliente vê o andamento." text="No Business, a operação também ganha leitura financeira completa e um portal externo para reduzir mensagens de cobrança e status.">
            <div className="grid gap-3 sm:grid-cols-2">
              <ProductWindow title="Financeiro" subtitle="rentabilidade">
                <div className="grid grid-cols-2 gap-2"><Metric label="Receita" value="R$ 12.840" tone="green" /><Metric label="Custos" value="R$ 6.210" tone="amber" /><Metric label="Resultado" value="R$ 6.630" tone="green" /><Metric label="Margem" value="51,6%" tone="cyan" /></div>
                <div className="mt-3 rounded-xl border border-next-cyan/15 bg-next-cyan/[.035] p-3"><p className="text-[8px] uppercase tracking-wide text-white/30">Visão gerencial</p><p className="mt-1 text-lg font-black text-next-cyan">DRE + caixa + balanço</p></div>
              </ProductWindow>
              <ProductWindow title="Portal do Cliente" subtitle="link externo">
                <div className="flex items-center justify-between"><div><p className="text-[8px] uppercase text-white/28">Ciclo atual</p><p className="mt-1 text-xs font-black">Studio Aurora</p></div><StatusPill tone="cyan">72%</StatusPill></div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full w-[72%] bg-gradient-to-r from-next-pink to-next-cyan" /></div>
                <div className="mt-3 grid grid-cols-3 gap-2"><Metric label="Tarefas" value="7/10" /><Metric label="Entregas" value="9/12" /><Metric label="Agenda" value="3" /></div>
                <div className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-emerald-500/90 px-3 py-2.5 text-[9px] font-black text-black"><Send className="h-3.5 w-3.5" />Compartilhar no WhatsApp</div>
              </ProductWindow>
            </div>
          </FeatureScene>
        </div>
      </section>

      <section className="px-5 py-20 sm:px-8 sm:py-28">
        <div className="mx-auto max-w-7xl">
          <div className="grid items-end gap-8 lg:grid-cols-[1fr_.8fr]">
            <div><Kicker>Feito para quem vende e entrega</Kicker><h2 className="mt-4 max-w-3xl text-balance text-4xl font-black tracking-[-.045em] sm:text-6xl">Menos ferramenta para gerenciar. Mais operação para enxergar.</h2></div>
            <p className="max-w-xl text-sm leading-7 text-white/46 sm:text-base">Agências, produtoras, videomakers, designers, desenvolvedores, freelancers e equipes criativas que já passaram da fase de controlar tudo em planilha, conversa e memória.</p>
          </div>
          <div className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { Icon: LayoutDashboard, title: 'Gestão em um lugar', text: 'Clientes, contratos, ciclos, tarefas, entregas e financeiro com o mesmo contexto.' },
              { Icon: Video, title: 'Produção criativa', text: 'Roteiros, gravações, edição, aprovação e calendário editorial conectados.' },
              { Icon: Bot, title: 'IA útil', text: 'IA aplicada a proposta, roteiro, prioridade, risco e relatório. Sem virar enfeite.' },
            ].map(({ Icon, title, text }) => <div key={title} className="rounded-[1.75rem] border border-white/9 bg-white/[.022] p-6 sm:p-7"><Icon className="h-5 w-5 text-next-pink" /><p className="mt-5 text-lg font-black">{title}</p><p className="mt-2 text-sm leading-6 text-white/43">{text}</p></div>)}
          </div>
        </div>
      </section>

      <section id="planos" className="scroll-mt-24 border-y border-white/8 bg-[#080808] px-5 py-20 sm:px-8 sm:py-28">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 text-center"><Kicker cyan>Planos</Kicker><h2 className="mt-4 text-balance text-4xl font-black tracking-[-.045em] sm:text-6xl">Comece pelo nível certo</h2><p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/46 sm:text-base">Start para organizar. Business para operar com IA, MCP e financeiro completo. Pro e Pro Max para escalar equipe, automações e capacidade de IA.</p></div>
          <div className="grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-4">
            {Object.entries(PLANS).map(([key,plan]) => (
              <article key={key} className={`relative flex h-full flex-col overflow-hidden rounded-[2rem] border p-6 sm:p-8 ${plan.featured ? 'border-next-pink/45 bg-[linear-gradient(180deg,rgba(236,36,187,.08),rgba(255,255,255,.015))] shadow-[0_28px_90px_rgba(236,36,187,.10)]' : 'border-white/10 bg-white/[.022]'}`}>
                {plan.featured ? <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-next-pink to-transparent" /> : null}
                <div className="flex items-start justify-between gap-4"><div><p className={`text-[10px] font-black uppercase tracking-[.18em] ${plan.featured ? 'text-next-pink' : 'text-next-cyan'}`}>{plan.kicker}</p><h3 className="mt-2 text-3xl font-black">{plan.name}</h3></div>{plan.featured ? <span className="rounded-full border border-next-pink/25 bg-next-pink/10 px-3 py-1 text-[9px] font-black uppercase tracking-wide text-next-pink">Mais completo</span> : <span className="rounded-full border border-white/10 bg-white/[.03] px-3 py-1 text-[9px] font-black uppercase tracking-wide text-white/45">Comece aqui</span>}</div>
                <p className="mt-4 min-h-12 text-sm leading-6 text-white/50">{plan.description}</p>
                <div className="mt-7 flex min-h-14 items-end gap-2">{plan.contactOnly ? <span className="text-3xl font-black tracking-tight sm:text-4xl">Sob consulta</span> : <><span className="text-4xl font-black tracking-tight sm:text-5xl">{money(plan.monthly)}</span><span className="pb-1.5 text-sm text-white/38">/mês</span></>}</div>
                <p className="mt-2 text-xs text-white/28">{plan.contactOnly ? "Preço e implantação serão definidos antes da liberação comercial." : `Implantação: ${money(plan.setup)}`}</p>
                <div className="mt-7 flex-1 space-y-3 border-t border-white/10 pt-6">{plan.features.map((feature) => <div key={feature} className="flex items-start gap-2.5 text-sm text-white/72"><span className={`mt-0.5 inline-flex rounded-full border p-0.5 ${plan.featured ? 'border-next-pink/25 text-next-pink' : 'border-next-cyan/25 text-next-cyan'}`}><Check className="h-3 w-3" /></span><span>{feature}</span></div>)}</div>
                <button disabled={plan.contactOnly} onClick={() => !plan.contactOnly && setSelectedPlan(key)} className={`mt-8 w-full rounded-2xl px-4 py-3.5 text-sm font-black transition duration-300 disabled:cursor-not-allowed disabled:opacity-45 ${plan.featured ? 'bg-next-pink text-white shadow-[0_14px_38px_rgba(236,36,187,.18)] hover:brightness-110' : 'bg-white text-black hover:bg-white/90'}`}>{plan.contactOnly ? "Pro · preço em definição" : `Assinar ${plan.name}`}</button>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="px-5 py-20 sm:px-8 sm:py-28">
        <div className="mx-auto max-w-4xl">
          <div className="text-center"><Kicker>FAQ</Kicker><h2 className="mt-4 text-4xl font-black tracking-[-.04em] sm:text-5xl">Antes de começar</h2></div>
          <div className="mt-10 space-y-2.5">
            {FAQS.map(([question,answer],index) => {
              const open = openFaq === index;
              return <div key={question} className={`overflow-hidden rounded-2xl border transition ${open ? 'border-white/15 bg-white/[.035]' : 'border-white/8 bg-white/[.018] hover:border-white/12'}`}><button type="button" onClick={() => setOpenFaq(open ? null : index)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left sm:px-6 sm:py-5"><span className="text-sm font-black sm:text-base">{question}</span><ChevronDown className={`h-5 w-5 shrink-0 text-white/32 transition duration-300 ${open ? 'rotate-180 text-next-cyan' : ''}`} /></button><div className={`grid transition-all duration-300 ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}><div className="overflow-hidden"><p className="px-5 pb-5 text-sm leading-6 text-white/46 sm:px-6">{answer}</p></div></div></div>;
            })}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden border-t border-white/8 px-5 py-24 sm:px-8 sm:py-32">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_50%,rgba(236,36,187,.19),transparent_30%),radial-gradient(circle_at_70%_50%,rgba(34,211,238,.13),transparent_30%)]" />
        <div className="relative mx-auto max-w-4xl text-center">
          <p className="text-[10px] font-black uppercase tracking-[.24em] text-next-pink">Chega de administrar o caos</p>
          <h2 className="mt-5 text-balance text-5xl font-black tracking-[-.055em] sm:text-7xl">Sua operação merece um sistema</h2>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-7 text-white/50">Centralize o que hoje está dividido entre memória, WhatsApp, Drive, planilhas e ferramentas soltas.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><PrimaryButton onClick={() => goTo("planos")}>Escolher meu plano</PrimaryButton><PrimaryButton secondary onClick={() => goTo("produto")}>Ver o produto novamente</PrimaryButton></div>
          <div className="mt-8 inline-flex items-center gap-2 rounded-full border border-white/8 bg-white/[.02] px-3 py-1.5 text-[11px] text-white/38"><ShieldCheck className="h-4 w-4 text-next-cyan" />Checkout processado pelo Stripe</div>
        </div>
      </section>

      <div className="border-t border-white/8 bg-[#090909] px-5 py-5 text-center text-xs leading-6 text-white/50">Conexões autorizadas: Google Drive para organizar e enviar arquivos; Google Agenda para espelhar compromissos quando habilitado. <Link to="/next-os/privacidade.html" className="font-semibold text-next-cyan underline underline-offset-4">Como tratamos seus dados</Link>.</div>
      <footer className="border-t border-white/8 px-5 py-8 sm:px-8"><div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 text-xs text-white/45 sm:flex-row"><Wordmark compact /><span>Gestão, IA e automação para quem vende e entrega projetos.</span><nav aria-label="Informações legais" className="flex flex-wrap justify-center gap-x-5 gap-y-2"><Link to="/next-os/privacidade.html" className="hover:text-white">Privacidade</Link><Link to="/next-os/termos.html" className="hover:text-white">Termos de Serviço</Link></nav></div></footer>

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