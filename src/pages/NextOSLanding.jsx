import { useMemo, useState } from "react";
import { Check, Loader2, ShieldCheck, Sparkles, Workflow, WalletCards, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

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
      "Roteiros com Inteligência Artificial",
      "Propostas com Inteligência Artificial",
      "Contas a receber e pagar",
      "Até 5 usuários",
    ],
  },
  business: {
    name: "Business",
    monthly: 397,
    setup: 1290,
    users: 15,
    description: "Para equipes que querem operação, financeiro completo e Central IA no mesmo lugar.",
    featured: true,
    features: [
      "Tudo do plano Start",
      "Central de Inteligência Artificial",
      "Caixa e fluxo de caixa",
      "DRE e rentabilidade",
      "Balanço patrimonial gerencial",
      "Portal do Cliente",
      "Gestão financeira completa",
      "Até 15 usuários",
    ],
  },
};

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

export default function NextOSLanding() {
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [form, setForm] = useState({ empresaNome: "", adminNome: "", adminEmail: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const canceled = useMemo(() => new URLSearchParams(window.location.search).get("checkout") === "cancelado", []);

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
      <section className="relative overflow-hidden border-b border-white/10 px-5 py-20 sm:px-8 lg:py-28">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(236,36,187,.16),transparent_35%),radial-gradient(circle_at_80%_20%,rgba(34,211,238,.12),transparent_35%)]" />
        <div className="relative mx-auto max-w-6xl">
          <div className="max-w-3xl">
            <p className="text-xs font-bold uppercase tracking-[.22em] text-next-pink">Next OS para agências</p>
            <h1 className="mt-5 text-4xl font-black leading-tight sm:text-6xl">Sua agência organizada em um único sistema.</h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-white/60 sm:text-lg">Clientes, contratos, projetos, tarefas, entregáveis, financeiro e Inteligência Artificial trabalhando juntos — sem depender de várias planilhas e ferramentas espalhadas.</p>
            <div className="mt-8 flex flex-wrap gap-3 text-sm text-white/70">
              <span className="rounded-full border border-white/10 bg-white/[.04] px-4 py-2">Multiempresa e multiusuário</span>
              <span className="rounded-full border border-white/10 bg-white/[.04] px-4 py-2">Acesso por perfil</span>
              <span className="rounded-full border border-white/10 bg-white/[.04] px-4 py-2">Implantação guiada</span>
            </div>
          </div>
        </div>
      </section>

      {canceled ? <div className="mx-auto mt-6 max-w-6xl px-5 sm:px-8"><div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">Pagamento cancelado. Nenhuma cobrança foi concluída. Você pode escolher o plano novamente.</div></div> : null}

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <div className="mb-9 text-center">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-next-cyan">Planos</p>
          <h2 className="mt-2 text-3xl font-black sm:text-4xl">Comece pelo plano que combina com sua operação</h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-white/50">A implantação é cobrada uma única vez no primeiro pagamento. Depois, permanece somente a mensalidade.</p>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {Object.entries(PLANS).map(([key, plan]) => (
            <article key={key} className={`relative rounded-3xl border p-6 sm:p-8 ${plan.featured ? "border-next-pink/50 bg-next-pink/[.05]" : "border-white/10 bg-white/[.025]"}`}>
              {plan.featured ? <span className="absolute right-5 top-5 rounded-full bg-next-pink px-3 py-1 text-[10px] font-bold uppercase tracking-wide">Mais completo</span> : null}
              <p className="text-sm font-bold text-white/60">Next OS</p>
              <h3 className="mt-1 text-3xl font-black">{plan.name}</h3>
              <p className="mt-3 min-h-12 text-sm leading-6 text-white/55">{plan.description}</p>
              <div className="mt-7 flex items-end gap-2">
                <span className="text-4xl font-black">{money(plan.monthly)}</span><span className="pb-1 text-sm text-white/45">/mês</span>
              </div>
              <p className="mt-2 text-xs text-white/45">+ {money(plan.setup)} de implantação no primeiro pagamento</p>
              <div className="mt-6 space-y-3 border-t border-white/10 pt-6">
                {plan.features.map((feature) => <div key={feature} className="flex items-start gap-2 text-sm text-white/75"><Check className="mt-0.5 h-4 w-4 shrink-0 text-next-cyan" /><span>{feature}</span></div>)}
              </div>
              <button onClick={() => setSelectedPlan(key)} className={`mt-8 w-full rounded-2xl px-4 py-3.5 text-sm font-bold transition ${plan.featured ? "bg-next-pink text-white hover:brightness-110" : "bg-white text-black hover:bg-white/90"}`}>Assinar {plan.name}</button>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[.02] px-5 py-14 sm:px-8">
        <div className="mx-auto grid max-w-6xl gap-4 md:grid-cols-3">
          {[{ icon: Workflow, title: "Operação conectada", text: "O ciclo mensal liga tarefas, entregáveis, agenda e responsáveis." }, { icon: WalletCards, title: "Financeiro organizado", text: "Recebimentos, pagamentos, relatórios e, no Business, Caixa completo." }, { icon: Sparkles, title: "IA dentro do fluxo", text: "Roteiros e propostas no Start; Central IA operacional no Business." }].map(({ icon: Icon, title, text }) => <div key={title} className="rounded-2xl border border-white/10 bg-black/30 p-5"><Icon className="h-5 w-5 text-next-cyan" /><h3 className="mt-4 font-bold">{title}</h3><p className="mt-2 text-sm leading-6 text-white/50">{text}</p></div>)}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-14 text-center sm:px-8">
        <ShieldCheck className="mx-auto h-7 w-7 text-next-pink" />
        <h2 className="mt-4 text-2xl font-black">Pagamento seguro pelo Stripe</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-white/50">Após a confirmação do primeiro pagamento, o Next OS cria o workspace da sua empresa e libera o administrador inicial.</p>
      </section>

      {selectedPlan ? (
        <div className="fixed inset-0 z-[120] overflow-y-auto bg-black/80 p-4 backdrop-blur-sm" onClick={() => !loading && setSelectedPlan(null)}>
          <div className="mx-auto my-8 w-full max-w-lg rounded-3xl border border-white/10 bg-[#0b0b0b] p-6 shadow-2xl sm:p-8" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-xs font-bold uppercase tracking-[.18em] text-next-pink">Assinar Next OS</p><h2 className="mt-2 text-2xl font-black">Plano {PLANS[selectedPlan].name}</h2><p className="mt-1 text-sm text-white/50">Primeiro pagamento: {money(PLANS[selectedPlan].setup + PLANS[selectedPlan].monthly)}. Depois: {money(PLANS[selectedPlan].monthly)}/mês.</p></div>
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
