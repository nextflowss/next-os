import { useMemo, useState } from "react";
import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  CloudUpload,
  FileCheck2,
  FolderTree,
  FilePenLine,
  FileText,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageCircle,
  PlayCircle,
  ReceiptText,
  Send,
  ShieldCheck,
  Sparkles,
  UserRoundCog,
  Video,
  WalletCards,
  WandSparkles,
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
    description: "Para organizar vendas, produção e financeiro básico com IA para propostas e roteiros.",
    features: [
      "CRM de clientes",
      "Propostas personalizadas com IA",
      "Contratos em PDF",
      "Projetos, ciclos, tarefas e agenda",
      "Briefing direto pelo WhatsApp",
      "Entregáveis individuais + calendário editorial",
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
    featured: true,
    description: "Para quem quer gestão completa, Central IA e acompanhamento do cliente no mesmo fluxo.",
    features: [
      "Tudo do Start",
      "Central de Inteligência Artificial",
      "Mapeamento da operação em chat",
      "Prioridades, atrasos e situações em risco",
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
  ["O Next OS é só para agências?", "Não. Ele foi pensado para quem vende e entrega projetos ou produção criativa: agências, videomakers, filmmakers, designers, desenvolvedores, freelancers e equipes de conteúdo."],
  ["O que a IA realmente faz?", "Ela ajuda a gerar propostas e roteiros no Start. No Business, a Central IA também consulta a operação, identifica prioridades, atrasos e situações em risco, além de montar relatórios em PDF."],
  ["O sistema cria contrato e financeiro automaticamente?", "A partir do cliente e do serviço vendido, o Next OS reduz etapas manuais e permite gerar contrato, financeiro e projeto/ciclo de forma integrada, com ações guiadas e confirmações."],
  ["Posso usar o WhatsApp no processo?", "Sim. O sistema facilita ações como envio de briefing e compartilhamento do Portal do Cliente diretamente pelo WhatsApp."],
  ["Como funciona a organização com Google Drive?", "O Next OS centraliza o acesso ao Drive de cada cliente e trabalha com uma estrutura organizada por ativos fixos e competência. Roteiros gerados no sistema podem ser salvos na pasta correta, e a produção separa material bruto, material selecionado para edição e entregáveis finais."],
  ["Posso dividir o trabalho entre videomaker e editor?", "Sim. Você pode criar usuários, definir responsáveis e manter cada etapa ligada ao cliente e ao ciclo. Assim, quem está captando consegue enviar o material para o local correto e quem está editando acessa a mesma estrutura organizada."],
  ["O cliente entra no meu sistema?", "Não. No Business, ele recebe um link próprio para acompanhar andamento, agenda, entregáveis, arquivos e informações financeiras do ciclo sem acessar seu ambiente interno."],
  ["Preciso saber escrever roteiro?", "Não. O agente de roteiros ajuda a estruturar gancho, falas, cenas, takes e sequência de gravação."],
  ["O pagamento é seguro?", "Sim. O checkout e o processamento do pagamento são realizados pelo Stripe."],
];

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

function scrollToSection(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function Eyebrow({ children, cyan = false }) {
  return <p className={`text-[11px] font-black uppercase tracking-[.2em] ${cyan ? "text-next-cyan" : "text-next-pink"}`}>{children}</p>;
}

function CTA({ children, onClick, secondary = false, className = "" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${secondary ? "border border-white/12 bg-white/[.03] text-white/80 hover:bg-white/[.06]" : "bg-next-pink text-white hover:brightness-110"} inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-black transition ${className}`}
    >
      {children}{secondary ? null : <ArrowRight className="h-4 w-4" />}
    </button>
  );
}

function BrowserFrame({ title, children, accent = "pink" }) {
  const accentClass = accent === "cyan" ? "text-next-cyan" : "text-next-pink";
  return (
    <div className="overflow-hidden rounded-[1.6rem] border border-white/10 bg-[#0a0a0a] shadow-2xl">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[.02] px-4 py-3">
        <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-red-400/60" /><span className="h-2.5 w-2.5 rounded-full bg-amber-300/60" /><span className="h-2.5 w-2.5 rounded-full bg-green-400/60" /></div>
        <span className={`text-[10px] font-black uppercase tracking-[.16em] ${accentClass}`}>{title}</span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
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
    <main className="min-h-screen bg-[#050505] text-white">
      <header className="sticky top-0 z-[80] border-b border-white/10 bg-[#050505]/92 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex items-center gap-2"><NextLogo size="sm" /><span className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] font-black text-next-cyan">OS</span></button>
          <nav className="hidden items-center gap-7 text-sm text-white/55 lg:flex">
            <button onClick={() => goTo("problema")} className="hover:text-white">O problema</button>
            <button onClick={() => goTo("automacoes")} className="hover:text-white">Como funciona</button>
            <button onClick={() => goTo("ia")} className="hover:text-white">IA</button>
            <button onClick={() => goTo("planos")} className="hover:text-white">Planos</button>
            <button onClick={() => goTo("planos")} className="rounded-xl bg-next-pink px-4 py-2.5 font-bold text-white">Conhecer o Next OS</button>
          </nav>
          <button type="button" onClick={() => setMenuOpen((value) => !value)} className="rounded-xl border border-white/10 p-2 lg:hidden">{menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
        </div>
        {menuOpen ? <div className="border-t border-white/10 bg-[#080808] px-5 py-4 lg:hidden">{[["problema","O problema"],["automacoes","Como funciona"],["ia","IA"],["planos","Planos"]].map(([id,label]) => <button key={id} onClick={() => goTo(id)} className="block w-full rounded-xl px-3 py-3 text-left text-sm text-white/70 hover:bg-white/[.04]">{label}</button>)}</div> : null}
      </header>

      <section className="relative overflow-hidden border-b border-white/10 px-5 py-20 sm:px-8 lg:py-28">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_20%,rgba(236,36,187,.18),transparent_34%),radial-gradient(circle_at_80%_20%,rgba(34,211,238,.14),transparent_34%)]" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.02fr_.98fr]">
          <div>
            <Eyebrow>Gestão + IA + automação</Eyebrow>
            <h1 className="mt-5 text-4xl font-black leading-[1.05] sm:text-6xl lg:text-7xl">Você não perde tempo só executando. Você perde venda antes do projeto começar.</h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-white/60 sm:text-lg">Proposta que demora, contrato que não sai, briefing espalhado, roteiro feito do zero e equipe sem saber o próximo passo. O Next OS conecta essas etapas e usa IA para acelerar o que mais trava sua operação.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row"><CTA onClick={() => goTo("automacoes")}>Ver o fluxo na prática</CTA><CTA secondary onClick={() => goTo("planos")}>Conhecer os planos</CTA></div>
            <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-xs text-white/50">{["Agências", "Videomakers", "Filmmakers", "Designers", "Desenvolvedores", "Freelancers"].map((item) => <span key={item} className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-next-cyan" />{item}</span>)}</div>
          </div>
          <BrowserFrame title="Next OS · automação comercial" accent="cyan">
            <div className="space-y-3">
              <div className="rounded-2xl border border-next-pink/20 bg-next-pink/[.045] p-4"><div className="flex items-center justify-between"><div><p className="text-[10px] uppercase tracking-wider text-white/35">Lead / cliente</p><p className="mt-1 font-black">Studio Aurora</p></div><span className="rounded-full border border-green-400/20 bg-green-400/10 px-2 py-1 text-[10px] font-bold text-green-300">CRM</span></div></div>
              <div className="grid gap-2 sm:grid-cols-2">{[[WandSparkles,"Gerar proposta com IA","PDF em minutos"],[FilePenLine,"Gerar contrato","PDF personalizado"],[WalletCards,"Criar financeiro","Cobranças vinculadas"],[Workflow,"Abrir projeto/ciclo","Tarefas e agenda"]].map(([Icon,title,text]) => <div key={title} className="rounded-2xl border border-white/8 bg-white/[.025] p-3"><Icon className="h-4 w-4 text-next-cyan" /><p className="mt-2 text-xs font-black">{title}</p><p className="mt-1 text-[10px] text-white/35">{text}</p></div>)}</div>
              <div className="flex items-center gap-2 rounded-xl border border-next-cyan/15 bg-next-cyan/[.035] px-3 py-2.5 text-[11px] text-white/60"><Zap className="h-4 w-4 text-next-cyan" />Menos etapas manuais entre a venda e a execução.</div>
            </div>
          </BrowserFrame>
        </div>
      </section>

      {canceled ? <div className="mx-auto mt-6 max-w-7xl px-5 sm:px-8"><div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">Pagamento cancelado. Nenhuma cobrança foi concluída.</div></div> : null}

      <section id="problema" className="scroll-mt-24 px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><Eyebrow cyan>A dor de quem vende serviço</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">A operação começa a perder dinheiro quando o processo depende de você lembrar de tudo.</h2><p className="mt-4 text-sm leading-7 text-white/50 sm:text-base">O problema não é falta de trabalho. É proposta atrasada, contrato parado, ideia faltando e entrega sem visão do todo.</p></div>
          <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {[[ReceiptText,"A proposta demora","O cliente pediu orçamento e você ainda está montando PDF, preço e texto."],[FileCheck2,"O contrato vira retrabalho","Você fecha a venda e começa outra sequência manual para documento, cobrança e projeto."],[Video,"Faltam ideias para gravar","Você tem que pensar gancho, fala, take, cena e sequência do zero."],[LayoutDashboard,"A operação fica na cabeça","Atrasos, prioridades, entregas e agenda dependem de alguém cobrar no WhatsApp."]].map(([Icon,title,text]) => <div key={title} className="rounded-3xl border border-white/10 bg-white/[.02] p-6"><Icon className="h-6 w-6 text-next-pink" /><h3 className="mt-4 text-lg font-black">{title}</h3><p className="mt-2 text-sm leading-6 text-white/45">{text}</p></div>)}
          </div>
        </div>
      </section>

      <section id="automacoes" className="scroll-mt-24 border-y border-white/10 bg-white/[.018] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><Eyebrow>Do lead à entrega</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">O diferencial não é ter mais telas. É fazer uma etapa alimentar a próxima.</h2><p className="mt-4 text-white/50">O Next OS foi pensado para reduzir os intervalos entre vender, formalizar, organizar e entregar.</p></div>
          <div className="mt-12 grid gap-8 lg:grid-cols-2">
            <BrowserFrame title="1 · Propostas com IA" accent="pink"><div className="space-y-3"><div className="rounded-2xl border border-white/8 bg-black/40 p-4"><p className="text-[10px] uppercase text-white/30">Você</p><p className="mt-2 text-sm text-white/75">Monte uma proposta para produção de 8 vídeos mensais, gravação quinzenal e gestão de conteúdo.</p></div><div className="rounded-2xl border border-next-pink/20 bg-next-pink/[.045] p-4"><Sparkles className="h-4 w-4 text-next-pink" /><p className="mt-2 text-sm font-bold">Proposta estruturada</p><p className="mt-1 text-xs leading-5 text-white/45">Escopo, entregáveis, condições e apresentação prontos para revisão e geração em PDF.</p></div></div></BrowserFrame>
            <div className="flex flex-col justify-center"><Eyebrow cyan>Venda mais rápido</Eyebrow><h3 className="mt-3 text-3xl font-black">Pare de começar toda proposta de uma página em branco.</h3><p className="mt-4 text-sm leading-7 text-white/50">Você informa o contexto do cliente e o agente ajuda a montar a estrutura comercial. Depois você revisa e gera o PDF personalizado para enviar.</p></div>

            <div className="order-4 flex flex-col justify-center lg:order-3"><Eyebrow>Depois da venda</Eyebrow><h3 className="mt-3 text-3xl font-black">Cliente cadastrado. Contrato, financeiro e projeto/ciclo seguem o mesmo fluxo.</h3><p className="mt-4 text-sm leading-7 text-white/50">Em vez de copiar dados para várias telas, o Next OS reaproveita o que já foi informado e reduz o trabalho de implantação do cliente.</p><div className="mt-5 flex flex-wrap gap-2 text-xs text-white/60">{['CRM', 'Contrato PDF', 'Financeiro', 'Projeto / Ciclo', 'Tarefas', 'Agenda'].map((item) => <span key={item} className="rounded-xl border border-white/10 bg-white/[.02] px-3 py-2">{item}</span>)}</div></div>
            <BrowserFrame title="2 · Cliente convertido" accent="cyan"><div className="space-y-3"><div className="flex items-center justify-between rounded-2xl border border-green-400/15 bg-green-400/[.035] p-4"><div><p className="text-[10px] uppercase text-white/30">Cliente</p><p className="mt-1 font-black">Studio Aurora</p></div><span className="text-[10px] font-bold text-green-300">ATIVO</span></div>{[[FileText,'Contrato personalizado','PDF pronto para assinatura'],[WalletCards,'Financeiro gerado','Contas vinculadas ao contrato'],[Workflow,'Ciclo aberto','Tarefas e entregáveis criados']].map(([Icon,title,text]) => <div key={title} className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[.02] p-3"><Icon className="h-4 w-4 text-next-cyan" /><div><p className="text-xs font-bold">{title}</p><p className="text-[10px] text-white/35">{text}</p></div></div>)}</div></BrowserFrame>

            <BrowserFrame title="3 · Briefing pelo WhatsApp" accent="pink"><div className="space-y-3"><div className="rounded-2xl border border-white/8 bg-black/40 p-4"><div className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-green-300" /><p className="text-xs font-bold">Coleta de briefing</p></div><p className="mt-3 text-xs leading-5 text-white/45">Olá! Para começarmos seu conteúdo deste ciclo, responda o briefing pelo link abaixo...</p></div><button className="w-full rounded-xl bg-green-500/90 px-3 py-2.5 text-xs font-black text-black">Abrir no WhatsApp</button></div></BrowserFrame>
            <div className="flex flex-col justify-center"><Eyebrow cyan>Menos cobrança manual</Eyebrow><h3 className="mt-3 text-3xl font-black">O briefing sai do sistema e chega no WhatsApp do cliente.</h3><p className="mt-4 text-sm leading-7 text-white/50">Você reduz a troca de mensagens soltas e consegue iniciar a produção com o contexto organizado.</p></div>

            <div className="order-8 flex flex-col justify-center lg:order-7"><Eyebrow>Produção guiada</Eyebrow><h3 className="mt-3 text-3xl font-black">Sem ideia para gravar? O agente de roteiros monta a estrutura com você.</h3><p className="mt-4 text-sm leading-7 text-white/50">Gancho, fala, takes, cenas, sequência e CTA. Você não precisa dominar roteiro técnico para chegar na gravação com um plano claro.</p></div>
            <BrowserFrame title="4 · Roteiros com IA" accent="cyan"><div className="space-y-2">{[['Gancho','“Você ainda perde tempo fazendo proposta do zero?”'],['Take 01','Plano médio · fala direta para câmera'],['Take 02','Close na tela mostrando geração da proposta'],['Take 03','Contrato e ciclo sendo criados'],['CTA','“Conheça o Next OS.”']].map(([a,b]) => <div key={a} className="rounded-xl border border-white/8 bg-white/[.02] p-3"><p className="text-[10px] font-black uppercase tracking-wide text-next-cyan">{a}</p><p className="mt-1 text-xs text-white/60">{b}</p></div>)}</div></BrowserFrame>
          </div>
          <div className="mt-12 text-center"><CTA onClick={() => goTo("ia")}>Ver o que a IA acompanha depois</CTA></div>
        </div>
      </section>

      <section className="px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-8 lg:grid-cols-[.9fr_1.1fr]">
            <div className="flex flex-col justify-center"><Eyebrow cyan>Execução organizada</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">Tarefas, agenda e entregáveis deixam de ser listas separadas.</h2><p className="mt-4 text-sm leading-7 text-white/50">A equipe acompanha quem faz, quando faz e o que precisa ser entregue. Cada entregável tem status próprio e o calendário editorial mostra o que está planejado, agendado ou publicado.</p><div className="mt-6 grid grid-cols-2 gap-2 text-xs text-white/60">{['Tarefas por responsável','Agenda de gravações','Reuniões','Prazos','Entregáveis individuais','Calendário editorial'].map((item) => <span key={item} className="rounded-xl border border-white/10 bg-white/[.02] px-3 py-2.5">{item}</span>)}</div></div>
            <BrowserFrame title="Calendário editorial" accent="pink"><div className="grid grid-cols-7 gap-1 text-center text-[9px] text-white/30">{['SEG','TER','QUA','QUI','SEX','SÁB','DOM'].map((d) => <span key={d} className="pb-2">{d}</span>)}{Array.from({length:14}).map((_,index) => <div key={index} className="min-h-16 rounded-lg border border-white/8 bg-white/[.015] p-1 text-left"><span>{index+17}</span>{[1,3,4,8,10].includes(index) ? <div className="mt-1 rounded-md border border-green-400/15 bg-green-400/[.06] px-1 py-1 text-[8px] text-green-300">Vídeo {String(index+1).padStart(2,'0')} · Publicado</div> : null}{[6,12].includes(index) ? <div className="mt-1 rounded-md border border-next-pink/15 bg-next-pink/[.06] px-1 py-1 text-[8px] text-next-pink">Storytelling · Edição</div> : null}</div>)}</div></BrowserFrame>
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[.018] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><Eyebrow cyan>Drive + equipe conectada</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">Quem está no campo e quem está no estúdio trabalham na mesma estrutura.</h2><p className="mt-4 text-sm leading-7 text-white/50 sm:text-base">O Next OS conecta responsáveis, tarefas e Google Drive para que o material não dependa de alguém mandar link, procurar pasta ou perguntar onde o arquivo foi salvo.</p></div>

          <div className="mt-12 grid items-center gap-8 lg:grid-cols-[.9fr_1.1fr]">
            <div className="space-y-4">
              <div className="rounded-3xl border border-next-pink/20 bg-next-pink/[.035] p-6"><div className="flex items-center gap-3"><div className="rounded-xl border border-next-pink/20 bg-next-pink/10 p-2 text-next-pink"><CloudUpload className="h-5 w-5" /></div><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-next-pink">Cenário real</p><h3 className="mt-1 text-xl font-black">Videomaker captando. Editor já preparando a edição.</h3></div></div><p className="mt-4 text-sm leading-7 text-white/50">O videomaker termina uma captação e envia o material para o destino correto do cliente. O editor, no estúdio, acessa a mesma organização e consegue começar o trabalho sem esperar alguém repassar arquivos manualmente.</p></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-white/10 bg-[#090909] p-4"><UserRoundCog className="h-5 w-5 text-next-cyan" /><p className="mt-3 font-black">Vários usuários e responsáveis</p><p className="mt-2 text-xs leading-5 text-white/45">Delegue videomaker, editor, atendimento, financeiro ou outros responsáveis conforme a função de cada pessoa.</p></div>
                <div className="rounded-2xl border border-white/10 bg-[#090909] p-4"><FolderTree className="h-5 w-5 text-next-pink" /><p className="mt-3 font-black">Acesso centralizado por cliente</p><p className="mt-2 text-xs leading-5 text-white/45">A estrutura do Drive fica vinculada ao cliente e ao ciclo, evitando pastas soltas e links perdidos.</p></div>
              </div>
            </div>

            <BrowserFrame title="Google Drive · estrutura automática" accent="cyan"><div className="space-y-2 text-xs"><div className="rounded-xl border border-next-cyan/15 bg-next-cyan/[.035] px-3 py-2.5 font-black">Cliente Alpha</div><div className="ml-4 space-y-2 border-l border-white/10 pl-4"><div className="rounded-xl border border-white/8 bg-white/[.02] px-3 py-2.5"><span className="text-next-pink">01_ATIVOS_FIXOS</span><p className="mt-1 text-[10px] text-white/35">Logotipos e outros arquivos de referência do cliente</p></div><div className="rounded-xl border border-white/8 bg-white/[.02] px-3 py-2.5"><span>2026 / Agosto</span><div className="mt-2 ml-3 space-y-1.5 text-[10px] text-white/50"><p>↳ <strong className="text-white/75">01_ROTEIROS</strong> · roteiros gerados e salvos pela automação</p><p>↳ <strong className="text-white/75">02_BRUTOS</strong> · fotos e vídeos da captação</p><p>↳ <strong className="text-white/75">03_PROJETOS</strong> · material selecionado para edição</p><p>↳ <strong className="text-white/75">04_ENTREGAVEIS</strong> · arquivos finalizados</p></div></div></div><div className="mt-3 flex items-center gap-2 rounded-xl border border-green-400/15 bg-green-400/[.035] px-3 py-2.5 text-[10px] text-green-300"><Check className="h-3.5 w-3.5" />Estrutura criada e acessível pelo Next OS</div></div></BrowserFrame>
          </div>

          <div className="mt-10 grid gap-3 md:grid-cols-4">
            {[['1','Roteiro criado','O agente gera a estrutura e o PDF pode ser salvo na pasta do ciclo.'],['2','Captação feita','O material bruto vai para a pasta correta do cliente.'],['3','Seleção para edição','Os arquivos escolhidos ficam separados para o editor.'],['4','Entrega final','O material aprovado fica organizado em Entregáveis.']].map(([number,title,text]) => <div key={number} className="rounded-2xl border border-white/10 bg-white/[.02] p-4"><span className="text-2xl font-black text-next-cyan/35">{number}</span><p className="mt-3 font-black">{title}</p><p className="mt-2 text-xs leading-5 text-white/40">{text}</p></div>)}
          </div>
        </div>
      </section>

      <section id="ia" className="scroll-mt-24 border-y border-white/10 bg-[#080808] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><Eyebrow>Business · Central IA</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">Se você quiser entender a operação inteira, converse com ela.</h2><p className="mt-4 text-white/50">No Business, a Central IA transforma o sistema em uma conversa sobre o que está acontecendo agora.</p></div>
          <div className="mt-10 grid items-center gap-8 lg:grid-cols-[1.15fr_.85fr]">
            <BrowserFrame title="Central IA" accent="pink"><div className="space-y-3"><div className="ml-auto max-w-[78%] rounded-2xl bg-next-pink/15 p-3 text-xs text-white/75">O que está atrasado e o que eu preciso priorizar hoje?</div><div className="max-w-[92%] rounded-2xl border border-white/10 bg-white/[.025] p-4"><p className="text-xs leading-6 text-white/65"><strong className="text-white">Prioridade 1:</strong> ciclo do Cliente Alpha tem 3 entregáveis sem responsável.<br/><strong className="text-white">Prioridade 2:</strong> gravação do Cliente Beta está atrasada.<br/><strong className="text-white">Risco:</strong> 2 contas vencidas podem impactar o fechamento do mês.</p><div className="mt-3 inline-flex items-center gap-1 rounded-lg border border-next-pink/20 bg-next-pink/[.05] px-2 py-1 text-[10px] text-next-pink"><FileText className="h-3 w-3" />Gerar relatório em PDF</div></div></div></BrowserFrame>
            <div><div className="space-y-3">{[[Bot,'Mapeamento da operação','Pergunte sobre tarefas, ciclos, clientes e situação da produção.'],[Zap,'Prioridades e riscos','Descubra o que precisa de atenção sem abrir módulo por módulo.'],[FileText,'Relatórios em PDF','Peça um relatório e baixe o documento gerado.'],[WandSparkles,'Ajustes guiados','A IA pode preparar ações no sistema, mantendo confirmação humana quando necessário.']].map(([Icon,title,text]) => <div key={title} className="flex gap-3 rounded-2xl border border-white/10 bg-white/[.02] p-4"><Icon className="mt-0.5 h-5 w-5 shrink-0 text-next-pink" /><div><p className="font-black">{title}</p><p className="mt-1 text-sm leading-6 text-white/45">{text}</p></div></div>)}</div></div>
          </div>
        </div>
      </section>

      <section className="px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid items-center gap-8 lg:grid-cols-2">
            <div><Eyebrow cyan>Business · Portal do Cliente</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">Seu cliente pergunta “como está o projeto?” e você responde com um link.</h2><p className="mt-4 text-sm leading-7 text-white/50">Direto pelo WhatsApp, o cliente recebe o Portal do Cliente e acompanha ciclo/projeto, agenda, gravações, publicações, entregáveis, arquivos finais e informações financeiras da competência.</p><p className="mt-5 text-sm font-bold text-white/75">Ele acompanha sem entrar no seu sistema interno.</p></div>
            <BrowserFrame title="Portal Cliente" accent="cyan"><div className="space-y-3"><div className="flex items-center justify-between"><div><p className="text-[10px] uppercase text-white/30">Ciclo agosto</p><p className="mt-1 font-black">Cliente Alpha</p></div><span className="rounded-full border border-next-cyan/20 bg-next-cyan/10 px-2 py-1 text-[10px] font-bold text-next-cyan">71%</span></div><div className="h-2 overflow-hidden rounded-full bg-white/8"><div className="h-full w-[71%] rounded-full bg-gradient-to-r from-next-pink to-next-cyan" /></div><div className="grid grid-cols-3 gap-2">{[['Tarefas','5/7'],['Entregáveis','9/12'],['Agenda','3 eventos']].map(([a,b]) => <div key={a} className="rounded-xl border border-white/8 p-3"><p className="text-[9px] text-white/30">{a}</p><p className="mt-1 text-xs font-black">{b}</p></div>)}</div><button className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-500/90 px-3 py-2.5 text-xs font-black text-black"><Send className="h-3.5 w-3.5" />Compartilhar no WhatsApp</button></div></BrowserFrame>
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[.018] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center"><Eyebrow>Para quem é</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">Se você vende um projeto e depois precisa entregar, o Next OS pode organizar seu fluxo.</h2></div>
          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[['Agências','Clientes, contratos, ciclos, entregáveis e financeiro.'],['Videomakers e filmmakers','Roteiros, gravações, edições, calendário e entregas.'],['Designers','Projetos, tarefas, aprovações e entregáveis individuais.'],['Desenvolvedores','Clientes, propostas, contratos, projetos e acompanhamento.'],['Freelancers','Organização comercial e operacional sem depender de planilhas.'],['Equipes criativas','Responsáveis, agenda, prioridades e visão da operação.']].map(([title,text]) => <div key={title} className="rounded-3xl border border-white/10 bg-[#090909] p-6"><p className="font-black">{title}</p><p className="mt-2 text-sm leading-6 text-white/45">{text}</p></div>)}</div>
        </div>
      </section>

      <section id="planos" className="scroll-mt-24 px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 text-center"><Eyebrow cyan>Planos</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">Comece com a automação que sua operação precisa agora.</h2><p className="mx-auto mt-3 max-w-2xl text-sm text-white/50">Os detalhes do primeiro pagamento aparecem no checkout seguro do Stripe.</p></div>
          <div className="grid items-stretch gap-5 lg:grid-cols-2">{Object.entries(PLANS).map(([key,plan]) => <article key={key} className={`relative flex h-full flex-col rounded-[2rem] border p-6 sm:p-8 ${plan.featured ? 'border-next-pink/50 bg-next-pink/[.05]' : 'border-white/10 bg-white/[.025]'}`}>{plan.featured ? <span className="absolute right-5 top-5 rounded-full bg-next-pink px-3 py-1 text-[10px] font-bold uppercase">Mais completo</span> : null}<p className="text-sm font-bold text-white/50">Next OS</p><h3 className="mt-1 text-3xl font-black">{plan.name}</h3><p className="mt-3 min-h-12 text-sm leading-6 text-white/55">{plan.description}</p><div className="mt-7 flex items-end gap-2"><span className="text-4xl font-black">{money(plan.monthly)}</span><span className="pb-1 text-sm text-white/45">/mês</span></div><div className="mt-6 flex-1 space-y-3 border-t border-white/10 pt-6">{plan.features.map((feature) => <div key={feature} className="flex items-start gap-2 text-sm text-white/75"><Check className="mt-0.5 h-4 w-4 shrink-0 text-next-cyan" /><span>{feature}</span></div>)}</div><button onClick={() => setSelectedPlan(key)} className={`mt-8 w-full rounded-2xl px-4 py-3.5 text-sm font-black ${plan.featured ? 'bg-next-pink text-white' : 'bg-white text-black'}`}>Assinar {plan.name}</button></article>)}</div>
        </div>
      </section>

      <section id="faq" className="border-t border-white/10 bg-[#080808] px-5 py-20 sm:px-8">
        <div className="mx-auto max-w-4xl"><div className="text-center"><Eyebrow>FAQ</Eyebrow><h2 className="mt-3 text-3xl font-black sm:text-5xl">Perguntas frequentes</h2></div><div className="mt-10 divide-y divide-white/10 overflow-hidden rounded-3xl border border-white/10 bg-white/[.02]">{FAQS.map(([question,answer],index) => { const open = openFaq === index; return <div key={question}><button type="button" onClick={() => setOpenFaq(open ? null : index)} className="flex w-full items-center justify-between gap-4 px-5 py-5 text-left"><span className="font-bold">{question}</span><ChevronDown className={`h-5 w-5 text-white/35 transition ${open ? 'rotate-180' : ''}`} /></button>{open ? <p className="px-5 pb-5 text-sm leading-7 text-white/50">{answer}</p> : null}</div>; })}</div></div>
      </section>

      <section className="relative overflow-hidden px-5 py-24 sm:px-8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_40%,rgba(236,36,187,.18),transparent_36%),radial-gradient(circle_at_75%_40%,rgba(34,211,238,.14),transparent_36%)]" />
        <div className="relative mx-auto max-w-4xl text-center"><PlayCircle className="mx-auto h-8 w-8 text-next-pink" /><h2 className="mt-5 text-4xl font-black sm:text-6xl">Venda mais rápido. Organize o que foi vendido. Entregue com mais clareza.</h2><p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-white/55">O Next OS não tenta ser só mais uma ferramenta. Ele conecta a jornada comercial e operacional para você gastar menos tempo montando processo e mais tempo fazendo o trabalho acontecer.</p><div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><CTA onClick={() => goTo("planos")}>Escolher meu plano</CTA><CTA secondary onClick={() => goTo("automacoes")}>Rever como funciona</CTA></div><div className="mt-8 inline-flex items-center gap-2 text-xs text-white/35"><ShieldCheck className="h-4 w-4 text-next-cyan" />Checkout processado pelo Stripe</div></div>
      </section>

      <footer className="border-t border-white/10 px-5 py-8 sm:px-8"><div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 text-xs text-white/35 sm:flex-row"><div className="flex items-center gap-2"><NextLogo size="sm" /><span>OS</span></div><span>Gestão, IA e automação para quem vende e entrega projetos.</span></div></footer>

      {selectedPlan ? <div className="fixed inset-0 z-[120] overflow-y-auto bg-black/80 p-4 backdrop-blur-sm" onClick={() => !loading && setSelectedPlan(null)}><div className="mx-auto my-8 w-full max-w-lg rounded-3xl border border-white/10 bg-[#0b0b0b] p-6 shadow-2xl sm:p-8" onClick={(event) => event.stopPropagation()}><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-next-pink">Assinar Next OS</p><h2 className="mt-2 text-2xl font-black">Plano {PLANS[selectedPlan].name}</h2><p className="mt-1 text-sm text-white/50">Mensalidade de {money(PLANS[selectedPlan].monthly)}/mês. Os detalhes do primeiro pagamento aparecem no Stripe.</p></div><button type="button" disabled={loading} onClick={() => setSelectedPlan(null)} className="rounded-xl border border-white/10 p-2 text-white/50"><X className="h-4 w-4" /></button></div><form onSubmit={beginCheckout} className="mt-6 space-y-4"><label className="block text-xs font-semibold text-white/60">Nome da empresa<input required minLength={2} value={form.empresaNome} onChange={(e) => setForm((old) => ({ ...old, empresaNome: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.05] px-4 py-3 text-sm text-white outline-none focus:border-next-pink/50" placeholder="Ex.: Studio Aurora" /></label><label className="block text-xs font-semibold text-white/60">Seu nome<input required minLength={2} value={form.adminNome} onChange={(e) => setForm((old) => ({ ...old, adminNome: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.05] px-4 py-3 text-sm text-white outline-none focus:border-next-pink/50" placeholder="Responsável pela conta" /></label><label className="block text-xs font-semibold text-white/60">E-mail do administrador<input required type="email" value={form.adminEmail} onChange={(e) => setForm((old) => ({ ...old, adminEmail: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[.05] px-4 py-3 text-sm text-white outline-none focus:border-next-pink/50" placeholder="voce@empresa.com.br" /></label>{error ? <div className="rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2 text-xs text-red-200">{error}</div> : null}<button disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-next-pink px-4 py-3.5 text-sm font-bold disabled:opacity-60">{loading ? <><Loader2 className="h-4 w-4 animate-spin" />Abrindo pagamento...</> : "Continuar para pagamento"}</button><p className="text-center text-[11px] leading-5 text-white/35">Você será redirecionado para o checkout seguro do Stripe.</p></form></div></div> : null}
    </main>
  );
}
