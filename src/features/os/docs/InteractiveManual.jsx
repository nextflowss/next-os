import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import {
  AlertTriangle, ArrowLeft, ArrowRight, BookOpenCheck, Check,
  CheckCircle2, ChevronDown, CircleHelp, ExternalLink, ListChecks,
  LockKeyhole, RotateCcw, Search, Sparkles, X,
} from "lucide-react";
import {
  canOpenManualRoute, filterManualGuides, GUIDE_CONTEXT,
  MANUAL_CATEGORIES, MANUAL_FAQ,
} from "./manualToolkit";

const SELECTED = "border-next-pink/50 bg-next-pink/10 text-next-pink";
const UNSELECTED = "border-border bg-secondary/30 text-muted-foreground hover:text-foreground hover:border-next-pink/30";

function ManualRouteLink({ to, children, canAccessModule, className = "" }) {
  if (!to) return null;
  if (!canOpenManualRoute(to, canAccessModule)) {
    return <p role="status" className="inline-flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
      <LockKeyhole className="h-3.5 w-3.5 shrink-0" /> Acesso indisponível para este perfil
    </p>;
  }
  return <Link to={to} className={"inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-next-pink px-3.5 py-2 text-sm font-bold text-white transition-colors hover:bg-next-pink/90 " + className}>
    {children}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
  </Link>;
}

function Guidance({ label, children }) {
  if (!children) return null;
  return <div className="min-w-0">
    <h3 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</h3>
    <p className="mt-1 text-sm leading-6 text-foreground/85">{children}</p>
  </div>;
}

function GuideWorkspace({ guide, checked = [], onCheck, onReset, canAccessModule }) {
  const Icon = guide.icon || BookOpenCheck;
  const details = GUIDE_CONTEXT[guide.id] || {};
  const done = checked.length;
  const allDone = guide.steps.length > 0 && done === guide.steps.length;
  return <article data-testid="manual-guide" aria-label={guide.title} className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
    <header className="border-b border-border px-4 py-4 sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-next-pink/20 bg-next-pink/10 text-next-pink"><Icon className="h-5 w-5" /></div>
        <div className="min-w-0 flex-1">
          <span className="text-[11px] font-semibold text-next-cyan">{guide.category}</span>
          <h2 className="mt-0.5 break-words text-lg font-black text-foreground sm:text-xl">{guide.title}</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{guide.summary}</p>
        </div>
      </div>
    </header>

    <div className="space-y-5 px-4 py-4 sm:px-5">
      <section aria-label="Entenda antes">
        <div className="grid gap-3 sm:grid-cols-2">
          <Guidance label="Para que serve">{guide.summary}</Guidance>
          <Guidance label="Quando usar">{details.when}</Guidance>
          <Guidance label="Quem pode acessar">Depende do plano, do papel e dos módulos habilitados no seu perfil.</Guidance>
          <Guidance label="O que aparece na tela">{details.screen}</Guidance>
        </div>
      </section>

      <section aria-label="Passo a passo" className="rounded-xl border border-border bg-secondary/30 p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-black text-foreground"><ListChecks className="h-4 w-4 text-next-cyan" /> Passo a passo</h3>
            <p aria-live="polite" className="mt-1 text-[11px] text-muted-foreground">
              {done} de {guide.steps.length} passos marcados {allDone ? "· Guia concluído" : ""}
            </p>
          </div>
          {done > 0 ? <button type="button" onClick={onReset} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground">
            <RotateCcw className="h-3.5 w-3.5" /> Reiniciar
          </button> : null}
        </div>
        <div role="progressbar" aria-label={"Progresso de " + guide.title} aria-valuenow={done} aria-valuemin={0} aria-valuemax={guide.steps.length}
          className="mb-4 h-1.5 overflow-hidden rounded-full bg-border">
          <div className="h-full rounded-full bg-next-cyan transition-all" style={{ width: (guide.steps.length ? (done / guide.steps.length) * 100 : 0) + "%" }} />
        </div>
        <ol className="space-y-2">
          {guide.steps.map((step, index) => {
            const marked = checked.includes(index);
            return <li key={index}>
              <label className={"flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition " + (marked ? "border-emerald-400/25 bg-emerald-400/[0.07]" : "border-border/70 bg-card hover:border-next-cyan/30")}>
                <input type="checkbox" aria-label={"Concluir passo " + (index + 1)} checked={marked}
                  onChange={() => onCheck(index)} className="mt-1 h-4 w-4 shrink-0 accent-cyan-400" />
                <span className={"min-w-0 flex-1 text-sm leading-6 " + (marked ? "text-muted-foreground" : "text-foreground/90")}>
                  <strong className="mr-1 text-next-cyan">{index + 1}.</strong> {step}
                </span>
                {marked ? <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" /> : null}
              </label>
            </li>;
          })}
        </ol>
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">A marcação é apenas para seu estudo nesta visita. Não conclui tarefas nem altera dados do Next OS.</p>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-xl border border-border bg-secondary/20 p-3">
          <Guidance label="O que acontece depois">{details.after}</Guidance>
          <div className="mt-3">
            <Guidance label="Exemplo prático">{details.example}</Guidance>
          </div>
        </section>
        <section className="rounded-xl border border-border bg-secondary/20 p-3">
          <h3 className="mb-2 flex items-center gap-2 text-xs font-bold text-foreground"><CheckCircle2 className="h-4 w-4 text-emerald-400" /> Cuidados</h3>
          <ul className="space-y-2">
            {guide.checks.map((check, index) => <li key={index} className="flex gap-2 text-xs leading-5 text-muted-foreground">
              <span className="text-next-cyan">•</span>{check}
            </li>)}
          </ul>
          {guide.note ? <p className="mt-3 flex gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 text-xs leading-5 text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{guide.note}</p> : null}
        </section>
      </div>

      {guide.to ? <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <span className="text-xs text-muted-foreground">Quer praticar? Abra o módulo correspondente.</span>
        <ManualRouteLink to={guide.to} canAccessModule={canAccessModule}>{guide.action || "Abrir módulo"}</ManualRouteLink>
      </div> : null}
    </div>
  </article>;
}

export function InteractiveManual({ guides, quickStart, shortcuts }) {
  const { canAccessModule } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Todos");
  const [checkedSteps, setCheckedSteps] = useState({});
  const [flowIndex, setFlowIndex] = useState(0);
  const [showFlow, setShowFlow] = useState(false);

  const available = useMemo(() => filterManualGuides(guides, search, category), [guides, search, category]);
  const requestedGuideId = params.get("guia") || "primeiros-passos";
  const selectedGuide = available.find((guide) => guide.id === requestedGuideId) || available[0] || null;
  const selectedId = selectedGuide?.id || "";
  const completed = checkedSteps[selectedId] || [];

  function selectGuide(id, resetFilters = false) {
    if (!guides.some((guide) => guide.id === id)) return;
    if (resetFilters) {
      setSearch("");
      setCategory("Todos");
    }
    const next = new URLSearchParams(params);
    next.set("guia", id);
    setParams(next);
  }
  function toggleStep(index) {
    setCheckedSteps((previous) => {
      const current = previous[selectedId] || [];
      const changed = current.includes(index) ? current.filter((item) => item !== index) : [...current, index];
      return { ...previous, [selectedId]: changed };
    });
  }
  const flow = quickStart[flowIndex];

  return <div className="os-page mx-auto w-full max-w-7xl">
    <header className="os-page-header mb-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-black text-foreground sm:text-2xl">Manual de Operação do Next OS</h1>
          <p className="mt-1 text-xs text-muted-foreground">Aprenda, pratique e encontre respostas no seu ritmo.</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-next-cyan/20 bg-next-cyan/5 px-2.5 py-1.5 text-[11px] font-semibold text-next-cyan">
          <BookOpenCheck className="h-3.5 w-3.5" /> Guias interativos
        </span>
      </div>
      <div className="relative mt-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} type="search"
          aria-label="Buscar no manual" placeholder="Buscar..."
          className="h-10 w-full rounded-lg border border-border bg-secondary pl-9 pr-10 text-sm text-foreground outline-none focus:border-next-pink/50" />
        {search ? <button type="button" onClick={() => setSearch("")} aria-label="Limpar busca" className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button> : null}
      </div>
    </header>

    <section aria-label="Ações mais procuradas" className="mb-3 rounded-2xl border border-border bg-card p-3">
      <h2 className="mb-2 text-sm font-black text-foreground">O que você quer fazer?</h2>
      <div className="flex flex-wrap gap-1.5">
        {[
          ["Novo cliente", "clientes"], ["Criar proposta", "propostas"],
          ["Ativar contrato", "contratos"], ["Receber", "cobrancas"],
          ["Produzir", "tarefas"], ["Portal", "portal"], ["Resolver erro", "problemas"],
        ].map(([label, id]) => <button type="button" key={id} onClick={() => selectGuide(id, true)}
          className="min-h-9 rounded-lg border border-border bg-secondary/40 px-3 py-1.5 text-xs font-semibold text-foreground/80 transition-colors hover:border-next-pink/40 hover:text-next-pink">
          {label}
        </button>)}
      </div>
    </section>

    <section className="mb-3 rounded-2xl border border-border bg-card">
      <button type="button" onClick={() => setShowFlow((value) => !value)} aria-expanded={showFlow}
        aria-controls="manual-quick-start" className="flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left">
        <span className="inline-flex items-center gap-2 text-sm font-bold text-foreground">
          <Sparkles className="h-4 w-4 text-next-pink" /> Comece nesta ordem <span className="text-xs font-normal text-muted-foreground">{quickStart.length} etapas</span>
        </span>
        <ChevronDown className={"h-4 w-4 shrink-0 text-muted-foreground transition-transform " + (showFlow ? "rotate-180" : "")} />
      </button>
      {showFlow ? <div id="manual-quick-start" className="border-t border-border p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-next-pink">Etapa {flow.number} de {quickStart.length}</p>
            <h3 className="mt-1 font-black text-foreground">{flow.title}</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{flow.text}</p>
          </div>
          <span className="shrink-0 rounded-lg bg-secondary px-2.5 py-1 text-xs text-foreground">{flowIndex + 1}/{quickStart.length}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" aria-label="Etapa anterior" disabled={flowIndex === 0}
            onClick={() => setFlowIndex((current) => Math.max(0, current - 1))}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-semibold text-foreground disabled:opacity-40">
            <ArrowLeft className="h-3.5 w-3.5" /> Anterior
          </button>
          <button type="button" aria-label="Próxima etapa" disabled={flowIndex === quickStart.length - 1}
            onClick={() => setFlowIndex((current) => Math.min(quickStart.length - 1, current + 1))}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-semibold text-foreground disabled:opacity-40">
            Próximo <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <div className="ml-auto">
            <ManualRouteLink to={flow.to} canAccessModule={canAccessModule}>Abrir {flow.title}</ManualRouteLink>
          </div>
        </div>
      </div> : null}
    </section>

    <div className="mb-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Categorias do manual">
      {["Todos", ...MANUAL_CATEGORIES].map((name) => <button type="button" key={name}
        aria-pressed={category === name} onClick={() => setCategory(name)}
        className={"shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors " + (category === name ? SELECTED : UNSELECTED)}>{name}</button>)}
    </div>

    {selectedGuide ? (
      <div className="grid min-w-0 gap-3 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside aria-label="Assuntos do manual" className="hidden self-start rounded-2xl border border-border bg-card p-2 lg:block">
          <p className="px-2 py-2 text-xs font-bold text-muted-foreground">{available.length} {available.length === 1 ? "assunto" : "assuntos"}</p>
          <nav className="max-h-[65vh] space-y-1 overflow-y-auto">
            {available.map((guide) => <button key={guide.id} type="button" onClick={() => selectGuide(guide.id)}
              aria-current={guide.id === selectedId ? "true" : undefined}
              className={"flex min-h-10 w-full items-start rounded-lg px-3 py-2 text-left text-sm leading-5 transition-colors " +
                (guide.id === selectedId ? SELECTED : "text-foreground/75 hover:bg-secondary")}>
              {guide.title}
            </button>)}
          </nav>
        </aside>
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-2 lg:hidden">
            <label htmlFor="manual-subject-select" className="shrink-0 text-xs font-semibold text-muted-foreground">Assunto</label>
            <select id="manual-subject-select" value={selectedId} onChange={(event) => selectGuide(event.target.value)}
              className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-card px-2 text-xs font-semibold text-foreground">
              {available.map((guide) => <option key={guide.id} value={guide.id}>{guide.title}</option>)}
            </select>
          </div>
          <GuideWorkspace guide={selectedGuide} checked={completed}
            onCheck={toggleStep}
            onReset={() => setCheckedSteps((previous) => ({ ...previous, [selectedId]: [] }))}
            canAccessModule={canAccessModule} />
        </div>
      </div>
    ) : (
      <section role="status" className="rounded-2xl border border-dashed border-border bg-card p-6 text-center">
        <CircleHelp className="mx-auto h-6 w-6 text-next-cyan" />
        <p className="mt-2 font-bold text-foreground">Nenhum guia encontrado</p>
        <p className="mt-1 text-sm text-muted-foreground">Tente outra palavra ou limpe os filtros.</p>
        <button type="button" onClick={() => { setSearch(""); setCategory("Todos"); }}
          className="mt-3 rounded-lg border border-border px-3 py-2 text-sm font-semibold">Limpar filtros</button>
      </section>
    )}

    <section className="mt-4 rounded-2xl border border-border bg-card p-3 sm:p-4">
      <h2 className="flex items-center gap-2 text-sm font-black text-foreground"><CircleHelp className="h-4 w-4 text-next-cyan" /> Dúvidas frequentes</h2>
      <div className="mt-2 divide-y divide-border">
        {MANUAL_FAQ.map((item) => <details key={item.id} className="group py-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
            {item.question}<ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="pb-3 text-sm leading-6 text-muted-foreground">
            <p>{item.answer}</p>
            <button type="button" onClick={() => selectGuide(item.guideId, true)}
              className="mt-2 inline-flex min-h-9 items-center gap-1.5 text-xs font-bold text-next-cyan hover:underline">
              Ver tutorial <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </details>)}
      </div>
    </section>

    <section className="mt-4 rounded-2xl border border-border bg-card p-3">
      <h2 className="mb-2 text-sm font-bold text-foreground">Atalhos de Produção</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {shortcuts.map((shortcut) => (
          canOpenManualRoute(shortcut.to, canAccessModule)
            ? <Link key={shortcut.to} to={shortcut.to} title={shortcut.description}
                className="flex min-h-10 items-center justify-center rounded-lg border border-border bg-secondary/40 px-2 text-center text-xs font-semibold text-foreground hover:border-next-cyan/30">
                {shortcut.label}
              </Link>
            : <span key={shortcut.to} className="flex min-h-10 items-center justify-center gap-1 rounded-lg border border-border px-2 text-center text-xs text-muted-foreground">
                <LockKeyhole className="h-3.5 w-3.5" /> {shortcut.label}
              </span>
        ))}
      </div>
    </section>

    <footer className="mt-4 px-2 pb-4 text-xs leading-5 text-muted-foreground">
      As orientações descrevem o uso do Next OS; a execução continua sujeita a permissões e confirmação do sistema. O manual não salva operações de negócio.
    </footer>
  </div>;
}
