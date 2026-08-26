import { useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Bot,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageSquareMore,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Users,
  Video,
  WalletCards,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import NextLogo from "@/components/NextLogo";

const PLANS = {
  start: {
    name: "Start",
    monthly: 197,
    setup: 690,
    users: 5,
    description: "Para organizar a operação e usar IA nos roteiros e propostas.",
    features: [
      "Clientes, contratos e projetos",
      "Ciclos, tarefas e entregáveis",
      "Agenda",
      "Roteiros com Inteligência Artificial",
      "Propostas com Inteligência Artificial",
      "Contas a receber",
      "Contas a pagar",
      "Até 5 usuários",
    ],
  },
  business: {
    name: "Business",
    monthly: 397,
    setup: 1290,
    users: 15,
    description: "Para equipes que querem operação, financeiro completo e Inteligência Artificial no mesmo lugar.",
    featured: true,
    features: [
      "Tudo do plano Start",
      "Central de Inteligência Artificial",
      "Caixa e fluxo de caixa",
      "DRE gerencial",
      "Rentabilidade por cliente, projeto e ciclo",
      "Balanço Patrimonial Gerencial",
      "Gestão de patrimônio",
      "Portal do Cliente",
      "Gestão financeira completa",
      "Até 15 usuários",
    ],
  },
};

const JOURNEY = [
  ["01", "Cadastre o cliente", "Guarde contatos, informações comerciais e dados importantes.", Users],
  ["02", "Organize o contrato", "Registre o que foi vendido, valores, condições e período do serviço.", FileText],
  ["03", "Abra o projeto ou ciclo", "Transforme o que foi vendido em trabalho organizado.", BriefcaseBusiness],
  ["04", "Distribua tarefas", "Defina responsáveis, prazos, gravações, edições e outras atividades.", CheckCircle2],
  ["05", "Acompanhe os entregáveis", "Veja o que está em produção, aprovação, agendado ou publicado.", Video],
  ["06", "Controle o financeiro", "Acompanhe recebimentos e pagamentos sem perder o histórico.", WalletCards],
];

const FAQS = [
  ["O Next OS funciona no celular?", "Sim. A interface foi preparada para computador, tablet e celular."],
  ["Posso cadastrar minha equipe?", "Sim. Você pode adicionar usuários de acordo com o limite do seu plano."],
  ["Cada funcionário vê tudo?", "Não. O acesso pode ser controlado conforme a função de cada pessoa dentro da empresa."],
  ["Posso acompanhar contas a receber?", "Sim. O Start já inclui contas a receber e contas a pagar. O Business adiciona Caixa, fluxo de caixa e relatórios avançados."],
  ["Qual a diferença entre Start e Business?", "O Start organiza a operação, agenda, financeiro básico e IA para roteiros e propostas. O Business adiciona Central IA, Caixa, DRE, rentabilidade, balanço, patrimônio e Portal do Cliente."],
  ["O Business possui Caixa?", "Sim. O Business libera Caixa, fluxo de caixa e recursos financeiros avançados."],
  ["O cliente consegue acessar meu sistema?", "Ele não entra no seu ambiente interno. No Business, você pode enviar um Portal do Cliente com as informações que ele precisa acompanhar."],
  ["A Inteligência Artificial faz alterações sozinha?", "Não. Ajustes guiados que alteram dados do sistema exigem confirmação humana. A IA ajuda; você continua no controle."],
  ["Posso cancelar minha assinatura?", "As condições de cancelamento aplicáveis são apresentadas no fluxo comercial e contratual da assinatura. Não adotamos uma regra diferente apenas nesta página."],
  ["O pagamento é seguro?", "Sim. O checkout e o processamento do pagamento são realizados pelo Stripe."],
];

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

function scrollToSection(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function SectionLabel({ children, cyan = false }) {
  return <p className={`text-[11px] font-black uppercase tracking-[0.2em] ${cyan ? "text-next-cyan" : "text-next-pink"}`}>{children}</p>;
}

function PrimaryButton({ children, onClick, className = "" }) {
  return (
    <button type="button" onClick={onClick} className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-next-pink px-5 py-3.5 text-sm font-black text-white transition hover:brightness-110 ${className}`}>
      {children}<ArrowRight className="h-4 w-4" />
    </button>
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
      setError(caught?.message || "Não foi possível abrir o pagamento agora.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#050505] pb-20 text-white md:pb-0">
      <header className="sticky top-0 z-[80] border-b border-white/10 bg-[#050505]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex items-center gap-2">
            <NextLogo size="sm" />
            <span className="rounded-md border border-white/10 bg-white/[.04] px-1.5 py-0.5 text-[10px] font-black tracking-wider text-next-cyan">OS</span>
          </button>
          <nav className="hidden items-center gap-7 text-sm text-white/60 lg:flex">
            <button onClick={() => goTo("como-funciona")} className="transition hover:text-white">Como funciona</button>
            <button onClick={() => goTo("recursos")} className="transition hover:text-white">Recursos</button>
            <button onClick={() => goTo("planos")} className="transition hover:text-white">Planos</button>
            <button onClick={() => goTo("faq")} className="transition hover:text-white">FAQ</button>
            <button onClick={() => goTo("planos")} className="rounded-xl bg-next-pink px-4 py-2.5 font-bold text-white transition hover:brightness-110">Conhecer o Next OS</button>
          </nav>
          <button type="button" onClick={() => setMenuOpen((value) => !value)} className="rounded-xl border border-white/10 p-2 text-white/70 lg:hidden" aria-label="Abrir menu">
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {menuOpen ? (
          <div className="border-t border-white/10 bg-[#080808] px-5 py-4 lg:hidden">
            <div className="mx-auto flex max-w-7xl flex-col gap-1">
              {[['como-funciona', 'Como funciona'], ['recursos', 'Recursos'], ['planos', 'Planos'], ['faq', 'FAQ']].map(([id, label]) => <button key={id} onClick={() => goTo(id)} className="rounded-xl px-3 py-3 text-left text-sm text-white/70 hover:bg-white/[.04] hover:text-white">{label}</button>)}
              <button onClick={() => goTo("planos")} className="mt-2 rounded-xl bg-next-pink px-4 py-3 text-sm font-bold">Conhecer o Next OS</button>
            </div>
          </div>
        ) : null}
      </header>

      <section className="relative overflow-hidden border-b border-white/10 px-5 py-20 sm:px-8 lg:py-28">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_20%,rgba(236,36,187,.18),transparent_34%),radial-gradient(circle_at_85%_25%,rgba(34,211,238,.14),transparent_36%)]" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.05fr_.95fr]">
          <div>
            <SectionLabel>Next OS para agências</SectionLabel>
            <h1 className="mt-5 max-w-4xl text-4xl font-black leading-[1.05] sm:text-6xl lg:text-7xl">Pare de administrar sua agência em várias planilhas e aplicativos.</h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-white/60 sm:text-lg">O Next OS reúne clientes, contratos, projetos, tarefas, entregáveis, financeiro e Inteligência Artificial em um único sistema.</p>
            <p className="mt-3 text-sm font-semibold text-white/80">Você abre o sistema e sabe o que precisa acontecer hoje.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <PrimaryButton onClick={() => goTo("planos")}>Quero organizar minha agência</PrimaryButton>
              <button type="button" onClick={() => goTo("como-funciona")} className="rounded-2xl border border-white/12 bg-white/[.03] px-5 py-3.5 text-sm font-bold text-white/80 transition hover:bg-white/[.06] hover:text-white">Ver como funciona</button>
            </div>
            <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-xs text-white/50">
              {['Implantação guiada', 'Acesso por usuário', 'Computador, tablet e celular'].map((item) => <span key={item} className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-next-cyan" />{item}</span>)}
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-xl">
            <div className="absolute -inset-8 rounded-full bg-next-pink/10 blur-3xl" />
            <div className="relative rounded-[2rem] border border-white/10 bg-[#0b0b0b] p-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div><p className="text-[10px] uppercase tracking-[.18em] text-white/35">Hoje</p><p className="mt-1 font-bold">Visão da operação</p></div>
                <div className="h-2.5 w-2.5 rounded-full bg-green-400 shadow-[0_0_18px_rgba(74,222,128,.7)]" />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[["Tarefas", "12", "text-next-cyan"], ["Entregáveis", "9/12", "text-next-pink"], ["Agenda", "3", "text-purple-300"], ["A receber", "R$ 4,2k", "text-green-300"]].map(([label, value, color]) => <div key={label} className="rounded-2xl border border-white/8 bg-white/[.025] p-3"><p className="text-[10px] text-white/35">{label}</p><p className={`mt-2 text-lg font-black ${color}`}>{value}</p></div>)}
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-[1.2fr_.8fr]">
                <div className="rounded-2xl border border-white/8 bg-white/[.025] p-4">
                  <p className="text-xs font-bold">O que precisa de atenção</p>
                  <div className="mt-3 space-y-2">
                    {['Gravação · Cliente Alpha · 10:00', 'Storytelling 06 · Em edição', 'Contrato Beta · Aprovação pendente'].map((item, index) => <div key={item} className="flex items-center gap-2 rounded-xl bg-black/40 px-3 py-2.5 text-[11px] text-white/60"><span className={`h-2 w-2 rounded-full ${index === 0 ? 'bg-next-cyan' : index === 1 ? 'bg-next-pink' : 'bg-amber-300'}`} />{item}</div>)}
                  </div>
                </div>
                <div className="rounded-2xl border border-next-pink/20 bg-next-pink/[.045] p-4">
                  <Sparkles className="h-5 w-5 text-next-pink" />
                  <p className="mt-3 text-sm font-black">IA dentro da operação</p>
                  <p className="mt-2 text-xs leading-5 text-white/45">Roteiros, propostas e, no Business, uma Central IA para consultar e orientar ajustes.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {canceled ? <div className="mx-auto mt-6 max-w-7xl px-5 sm:px-8"><div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">Pagamento cancelado. Nenhuma cobrança foi concluída. Você pode escolher o plano novamente.</div></div> : null}

      <section id="como-funciona" className="scroll-mt-24 px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <SectionLabel cyan>O problema</SectionLabel>
            <h2 className="mt-3 text-3xl font-black sm:text-5xl">Se sua operação depende da sua memória, alguma coisa sempre fica para trás.</h2>
            <p className="mt-4 text-sm leading-7 text-white/50 sm:text-base">Quando cada informação está em um lugar diferente, você perde tempo procurando em vez de administrar.</p>
          </div>
          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {["Qual cliente está esperando aprovação?", "Quem deveria editar esse vídeo?", "Esse cliente já pagou?", "Qual conteúdo deveria ser publicado hoje?", "O contrato já foi criado?", "Em qual pasta está o arquivo final?", "A equipe sabe o que precisa entregar?", "O que está atrasado agora?"].map((text) => <div key={text} className="rounded-2xl border border-white/10 bg-white/[.025] p-5 text-sm font-semibold leading-6 text-white/70">“{text}”</div>)}
          </div>
          <div className="mt-8 text-center"><PrimaryButton onClick={() => goTo("jornada")}>Quero centralizar minha operação</PrimaryButton></div>
        </div>
      </section>

      <section id="jornada" className="scroll-mt-24 border-y border-white/10 bg-white/[.018] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <SectionLabel>Uma operação conectada</SectionLabel>
            <h2 className="mt-3 text-3xl font-black sm:text-5xl">Agora imagine tudo isso conversando no mesmo sistema.</h2>
            <p className="mt-4 text-white/50">Quando um cliente entra, o Next OS ajuda a acompanhar o trabalho do início ao fim.</p>
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-2 text-xs font-black uppercase tracking-wide text-white/70">
            {['Cliente', 'Contrato', 'Projeto / Ciclo', 'Tarefas', 'Entregáveis', 'Agenda', 'Financeiro', 'Relatórios'].map((item, index, array) => <div key={item} className="contents"><span className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5">{item}</span>{index < array.length - 1 ? <ArrowRight className="h-4 w-4 text-next-pink" /> : null}</div>)}
          </div>

          <div className="mt-16 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {JOURNEY.map(([number, title, text, Icon]) => <div key={number} className="group rounded-3xl border border-white/10 bg-[#090909] p-6 transition hover:border-next-cyan/25"><div className="flex items-center justify-between"><span className="text-3xl font-black text-white/10">{number}</span><Icon className="h-5 w-5 text-next-cyan" /></div><h3 className="mt-5 text-lg font-black">{title}</h3><p className="mt-2 text-sm leading-6 text-white/45">{text}</p></div>)}
          </div>
          <div className="mt-8 text-center"><PrimaryButton onClick={() => goTo("recursos")}>Quero trabalhar dessa forma</PrimaryButton></div>
        </div>
      </section>

      <section id="recursos" className="scroll-mt-24 px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl space-y-16">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <SectionLabel cyan>Visão operacional</SectionLabel>
              <h2 className="mt-3 text-3xl font-black sm:text-4xl">Abra o Next OS e saiba o que precisa da sua atenção.</h2>
              <p className="mt-4 max-w-xl text-sm leading-7 text-white/50">Em vez de descobrir o dia pelo WhatsApp, planilha e memória da equipe, você encontra tarefas, gravações, entregas, atrasos, clientes, contratos, responsáveis e financeiro em uma visão organizada.</p>
              <div className="mt-6 grid grid-cols-2 gap-2 text-xs text-white/65 sm:grid-cols-3">{['Tarefas do dia', 'Gravações', 'Entregas próximas', 'Atrasos', 'Responsáveis', 'Publicações'].map((item) => <span key={item} className="rounded-xl border border-white/10 bg-white/[.025] px-3 py-2.5">{item}</span>)}</div>
            </div>
            <div className="rounded-3xl border border-next-cyan/20 bg-next-cyan/[.035] p-6">
              <LayoutDashboard className="h-6 w-6 text-next-cyan" /><p className="mt-5 text-sm font-black">Uma tela para começar o dia</p><div className="mt-4 space-y-3">{[['Hoje', '7 tarefas'], ['Atenção', '2 atrasos'], ['Agenda', 'Gravação às 14:00'], ['Produção', '9 de 12 entregáveis concluídos']].map(([a,b]) => <div key={a} className="flex items-center justify-between rounded-xl border border-white/8 bg-black/30 px-4 py-3"><span className="text-xs text-white/40">{a}</span><strong className="text-sm">{b}</strong></div>)}</div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-3xl border border-white/10 bg-[#090909] p-6 sm:p-8">
              <Video className="h-6 w-6 text-next-pink" /><h3 className="mt-4 text-2xl font-black">Cada entrega tem dono, prazo e status.</h3><p className="mt-3 text-sm leading-7 text-white/50">Vídeos, Reels, Storytelling, artes e outros materiais podem ser acompanhados individualmente. Você vê quantos foram contratados, quantos estão em produção e quantos já foram concluídos.</p>
              <div className="mt-6 flex flex-wrap gap-2">{['Planejado', 'Em produção', 'Em edição', 'Aprovação', 'Agendado', 'Publicado'].map((item, i) => <span key={item} className={`rounded-full border px-3 py-1.5 text-[11px] ${i === 5 ? 'border-green-400/20 bg-green-400/10 text-green-300' : 'border-white/10 text-white/55'}`}>{item}</span>)}</div>
            </div>
            <div className="rounded-3xl border border-white/10 bg-[#090909] p-6 sm:p-8">
              <CalendarDays className="h-6 w-6 text-next-cyan" /><h3 className="mt-4 text-2xl font-black">Agenda conectada ao trabalho.</h3><p className="mt-3 text-sm leading-7 text-white/50">Gravações, reuniões, publicações, compromissos, tarefas agendadas e encontros avulsos podem ficar ligados ao cliente, projeto ou ciclo.</p>
              <div className="mt-6 grid grid-cols-2 gap-2">{['Gravações', 'Reuniões', 'Publicações', 'Compromissos'].map((item) => <div key={item} className="rounded-xl border border-white/8 bg-white/[.02] px-3 py-3 text-xs text-white/60">{item}</div>)}</div>
            </div>
          </div>

          <div className="grid items-center gap-8 rounded-[2rem] border border-white/10 bg-white/[.018] p-6 sm:p-8 lg:grid-cols-[.9fr_1.1fr]">
            <div>
              <CircleDollarSign className="h-7 w-7 text-green-300" />
              <h3 className="mt-4 text-3xl font-black">Saiba o que entrou, o que precisa entrar e o que ainda precisa ser pago.</h3>
              <p className="mt-3 text-sm leading-7 text-white/50">No Start você organiza contas a receber, contas a pagar, histórico e status. No Business, o financeiro ganha uma camada completa de gestão.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {['Caixa', 'Fluxo de Caixa', 'DRE', 'Rentabilidade', 'Balanço Patrimonial Gerencial', 'Patrimônio'].map((item) => <div key={item} className="rounded-2xl border border-next-pink/15 bg-next-pink/[.035] p-4"><p className="text-[10px] font-black uppercase tracking-wider text-next-pink">Business</p><p className="mt-2 text-sm font-bold">{item}</p></div>)}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-3xl border border-next-pink/20 bg-next-pink/[.035] p-6 sm:p-8">
              <Bot className="h-7 w-7 text-next-pink" /><h3 className="mt-4 text-3xl font-black">IA que ajuda dentro da operação.</h3><p className="mt-3 text-sm leading-7 text-white/50">No Start, a IA ajuda a criar roteiros e propostas. No Business, a Central IA pode consultar sua operação, analisar situações, sugerir caminhos e preparar ajustes guiados com confirmação humana.</p><p className="mt-5 font-black text-white">A IA ajuda. Você continua no controle.</p>
            </div>
            <div className="rounded-3xl border border-next-cyan/20 bg-next-cyan/[.03] p-6 sm:p-8">
              <MessageSquareMore className="h-7 w-7 text-next-cyan" /><div className="mt-4 flex items-center gap-2"><h3 className="text-3xl font-black">Seu cliente também pode acompanhar.</h3></div><p className="mt-3 text-sm leading-7 text-white/50">No Business, você envia um link para o cliente acompanhar andamento do ciclo, agenda, reuniões, gravações, publicações, entregáveis, arquivos finais no Drive e financeiro da competência.</p><p className="mt-5 text-sm font-bold text-white/80">O cliente acompanha sem precisar ter acesso ao seu sistema interno.</p>
            </div>
          </div>
          <div className="text-center"><PrimaryButton onClick={() => goTo("planos")}>Conhecer os planos</PrimaryButton></div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[.018] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><SectionLabel>Antes e depois</SectionLabel><h2 className="mt-3 text-3xl font-black sm:text-5xl">Menos lugares para procurar. Mais clareza para administrar.</h2></div>
          <div className="mt-10 grid gap-5 lg:grid-cols-2">
            <div className="rounded-3xl border border-red-400/15 bg-red-400/[.025] p-6 sm:p-8"><p className="text-xs font-black uppercase tracking-[.18em] text-red-300">Antes</p><div className="mt-6 grid grid-cols-2 gap-2">{['WhatsApp', 'Planilha', 'Drive', 'Agenda', 'Notas', 'Financeiro separado', 'Informações na cabeça', 'Várias telas abertas'].map((item) => <div key={item} className="rounded-xl border border-white/8 bg-black/30 px-3 py-3 text-sm text-white/50">{item}</div>)}</div></div>
            <div className="rounded-3xl border border-next-cyan/20 bg-next-cyan/[.035] p-6 sm:p-8"><p className="text-xs font-black uppercase tracking-[.18em] text-next-cyan">Depois</p><h3 className="mt-6 text-4xl font-black">NEXT OS</h3><p className="mt-3 text-lg text-white/70">Tudo conectado em um único fluxo.</p><div className="mt-7 flex items-center gap-3 rounded-2xl border border-white/10 bg-black/30 p-4"><Workflow className="h-5 w-5 text-next-pink" /><p className="text-sm text-white/65">Cliente → contrato → produção → agenda → financeiro → acompanhamento.</p></div></div>
          </div>
        </div>
      </section>

      <section className="px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><SectionLabel cyan>Para quem é</SectionLabel><h2 className="mt-3 text-3xl font-black sm:text-5xl">O Next OS foi pensado para quem vive uma operação de verdade.</h2></div>
          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{['Agências de marketing', 'Social Media', 'Produtoras', 'Videomakers com equipe', 'Consultorias', 'Times de comunicação', 'Equipes de conteúdo', 'Operações criativas'].map((item) => <div key={item} className="rounded-2xl border border-white/10 bg-white/[.02] p-5 text-center text-sm font-bold text-white/70">{item}</div>)}</div>
        </div>
      </section>

      <section id="planos" className="scroll-mt-24 border-y border-white/10 bg-[#080808] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 text-center">
            <SectionLabel>Planos</SectionLabel>
            <h2 className="mt-3 text-3xl font-black sm:text-5xl">Escolha o plano que combina com sua operação.</h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-white/50">Você escolhe o plano e continua para o checkout seguro do Stripe.</p>
          </div>
          <div className="grid items-stretch gap-5 lg:grid-cols-2">
            {Object.entries(PLANS).map(([key, plan]) => (
              <article key={key} className={`relative flex h-full flex-col rounded-[2rem] border p-6 sm:p-8 ${plan.featured ? "border-next-pink/50 bg-next-pink/[.05]" : "border-white/10 bg-white/[.025]"}`}>
                {plan.featured ? <span className="absolute right-5 top-5 rounded-full bg-next-pink px-3 py-1 text-[10px] font-bold uppercase tracking-wide">Mais completo</span> : null}
                <p className="text-sm font-bold text-white/50">Next OS</p>
                <h3 className="mt-1 text-3xl font-black">{plan.name}</h3>
                <p className="mt-3 min-h-12 text-sm leading-6 text-white/55">{plan.description}</p>
                <div className="mt-7 flex items-end gap-2"><span className="text-4xl font-black">{money(plan.monthly)}</span><span className="pb-1 text-sm text-white/45">/mês</span></div>
                <div className="mt-6 flex-1 space-y-3 border-t border-white/10 pt-6">{plan.features.map((feature) => <div key={feature} className="flex items-start gap-2 text-sm text-white/75"><Check className="mt-0.5 h-4 w-4 shrink-0 text-next-cyan" /><span>{feature}</span></div>)}</div>
                <button onClick={() => setSelectedPlan(key)} className={`mt-8 w-full rounded-2xl px-4 py-3.5 text-sm font-black transition ${plan.featured ? "bg-next-pink text-white hover:brightness-110" : "bg-white text-black hover:bg-white/90"}`}>Assinar {plan.name}</button>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><SectionLabel cyan>Como começar</SectionLabel><h2 className="mt-3 text-3xl font-black sm:text-5xl">Três passos para colocar sua operação dentro do Next OS.</h2></div>
          <div className="mt-10 grid gap-4 md:grid-cols-3">{[['1', 'Escolha seu plano', 'Compare Start e Business e escolha o que faz sentido para sua equipe.'], ['2', 'Faça sua assinatura', 'Você continua para o checkout seguro processado pelo Stripe.'], ['3', 'Receba seu ambiente', 'Sua empresa recebe um espaço próprio e o administrador inicial começa a configuração.']].map(([n,t,d]) => <div key={n} className="rounded-3xl border border-white/10 bg-white/[.02] p-6"><span className="text-4xl font-black text-next-pink/30">{n}</span><h3 className="mt-5 text-lg font-black">{t}</h3><p className="mt-2 text-sm leading-6 text-white/45">{d}</p></div>)}</div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[.018] px-5 py-20 sm:px-8">
        <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-2">
          <div className="rounded-3xl border border-next-cyan/20 bg-next-cyan/[.03] p-6 sm:p-8"><Shield className="h-7 w-7 text-next-cyan" /><h3 className="mt-4 text-3xl font-black">Cada empresa possui seu próprio ambiente.</h3><div className="mt-5 space-y-3 text-sm leading-6 text-white/55"><p>Seus clientes, financeiro, contratos e equipe ficam separados dos dados de outras empresas.</p><p>Cada usuário acessa somente o que sua função permite.</p></div></div>
          <div className="rounded-3xl border border-white/10 bg-[#090909] p-6 sm:p-8"><Smartphone className="h-7 w-7 text-next-pink" /><h3 className="mt-4 text-3xl font-black">Você não precisa mudar tudo de uma vez.</h3><p className="mt-3 text-sm leading-7 text-white/50">A implantação pode começar pela rotina que mais precisa de organização e evoluir conforme sua equipe se adapta.</p></div>
        </div>
      </section>

      <section className="px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><SectionLabel>Quebra de objeções</SectionLabel><h2 className="mt-3 text-3xl font-black sm:text-5xl">Talvez você esteja pensando nisso.</h2></div>
          <div className="mt-10 grid gap-4 md:grid-cols-2">{[
            ["Minha equipe não entende sistemas complicados.", "O Next OS foi desenvolvido para uma operação visual e direta."],
            ["Já uso Drive.", "Continue usando. O Next OS ajuda a organizar onde cada arquivo deve estar."],
            ["Minha empresa é pequena.", "O Start foi criado para operações menores que precisam organizar o crescimento."],
            ["Tenho várias pessoas na equipe.", "Você pode criar usuários e controlar o acesso conforme a função de cada pessoa."],
          ].map(([q,a]) => <div key={q} className="rounded-3xl border border-white/10 bg-white/[.02] p-6"><p className="font-black">“{q}”</p><p className="mt-3 text-sm leading-6 text-white/50">{a}</p></div>)}</div>
        </div>
      </section>

      <section id="faq" className="scroll-mt-24 border-t border-white/10 bg-[#080808] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-4xl">
          <div className="text-center"><SectionLabel cyan>FAQ</SectionLabel><h2 className="mt-3 text-3xl font-black sm:text-5xl">Perguntas frequentes</h2></div>
          <div className="mt-10 divide-y divide-white/10 overflow-hidden rounded-3xl border border-white/10 bg-white/[.02]">
            {FAQS.map(([question, answer], index) => {
              const open = openFaq === index;
              return <div key={question}><button type="button" onClick={() => setOpenFaq(open ? null : index)} className="flex w-full items-center justify-between gap-4 px-5 py-5 text-left sm:px-6"><span className="font-bold">{question}</span><ChevronDown className={`h-5 w-5 shrink-0 text-white/35 transition ${open ? 'rotate-180' : ''}`} /></button>{open ? <p className="px-5 pb-5 text-sm leading-7 text-white/50 sm:px-6">{answer}</p> : null}</div>;
            })}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden px-5 py-24 sm:px-8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_40%,rgba(236,36,187,.18),transparent_36%),radial-gradient(circle_at_75%_40%,rgba(34,211,238,.14),transparent_36%)]" />
        <div className="relative mx-auto max-w-4xl text-center">
          <Zap className="mx-auto h-8 w-8 text-next-pink" />
          <h2 className="mt-5 text-4xl font-black sm:text-6xl">Sua operação não precisa continuar espalhada.</h2>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-white/55">Centralize clientes, contratos, produção, agenda e financeiro e tenha uma visão clara do que está acontecendo na sua empresa.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><PrimaryButton onClick={() => goTo("planos")}>Começar com o Next OS</PrimaryButton><button type="button" onClick={() => goTo("planos")} className="rounded-2xl border border-white/12 bg-white/[.03] px-5 py-3.5 text-sm font-bold text-white/80 hover:bg-white/[.06]">Comparar os planos</button></div>
          <div className="mt-8 inline-flex items-center gap-2 text-xs text-white/35"><ShieldCheck className="h-4 w-4 text-next-cyan" /> Checkout processado pelo Stripe</div>
        </div>
      </section>

      <footer className="border-t border-white/10 px-5 py-8 sm:px-8"><div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 text-xs text-white/35 sm:flex-row"><div className="flex items-center gap-2"><NextLogo size="sm" /><span>OS</span></div><span>Organização, controle e clareza para sua operação.</span></div></footer>

      <button type="button" onClick={() => goTo("planos")} className="fixed bottom-4 right-5 z-[70] hidden rounded-2xl border border-next-pink/30 bg-[#0a0a0a]/95 px-4 py-3 text-xs font-black text-white shadow-2xl backdrop-blur md:inline-flex md:items-center md:gap-2">Ver planos <ArrowRight className="h-4 w-4 text-next-pink" /></button>
      <button type="button" onClick={() => goTo("planos")} className="fixed inset-x-4 bottom-4 z-[70] rounded-2xl bg-next-pink px-4 py-3.5 text-sm font-black text-white shadow-2xl md:hidden">Conhecer planos</button>

      {selectedPlan ? (
        <div className="fixed inset-0 z-[120] overflow-y-auto bg-black/80 p-4 backdrop-blur-sm" onClick={() => !loading && setSelectedPlan(null)}>
          <div className="mx-auto my-8 w-full max-w-lg rounded-3xl border border-white/10 bg-[#0b0b0b] p-6 shadow-2xl sm:p-8" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-xs font-bold uppercase tracking-[.18em] text-next-pink">Assinar Next OS</p><h2 className="mt-2 text-2xl font-black">Plano {PLANS[selectedPlan].name}</h2><p className="mt-1 text-sm text-white/50">Mensalidade de {money(PLANS[selectedPlan].monthly)}/mês. Os detalhes do primeiro pagamento aparecem no checkout seguro do Stripe.</p></div>
              <button type="button" disabled={loading} onClick={() => setSelectedPlan(null)} className="rounded-xl border border-white/10 p-2 text-white/50 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={beginCheckout} className="mt-6 space-y-4">
              <label className="block text-xs font-semibold text-white/60">Nome da empresa<input required minLength={2} value={form.empresaNome} onChange={(e) => setForm((old) => ({ ...old, empresaNome: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.05] px-4 py-3 text-sm text-white outline-none focus:border-next-pink/50" placeholder="Ex.: Agência Exemplo" /></label>
              <label className="block text-xs font-semibold text-white/60">Seu nome<input required minLength={2} value={form.adminNome} onChange={(e) => setForm((old) => ({ ...old, adminNome: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.05] px-4 py-3 text-sm text-white outline-none focus:border-next-pink/50" placeholder="Responsável pela conta" /></label>
              <label className="block text-xs font-semibold text-white/60">E-mail do administrador<input required type="email" value={form.adminEmail} onChange={(e) => setForm((old) => ({ ...old, adminEmail: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.05] px-4 py-3 text-sm text-white outline-none focus:border-next-pink/50" placeholder="voce@empresa.com.br" /></label>
              {error ? <div className="rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2 text-xs text-red-200">{error}</div> : null}
              <button disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-next-pink px-4 py-3.5 text-sm font-bold disabled:opacity-60">{loading ? <><Loader2 className="h-4 w-4 animate-spin" /> Abrindo pagamento...</> : "Continuar para pagamento"}</button>
              <p className="text-center text-[11px] leading-5 text-white/35">Você será redirecionado para o checkout seguro do Stripe.</p>
            </form>
          </div>
        </div>
      ) : null}
    </main>
  );
}
