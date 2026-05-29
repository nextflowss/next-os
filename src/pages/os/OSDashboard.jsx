// @ts-nocheck
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  Clock,
  DollarSign,
  FileText,
  Film,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";

import { ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { useDashboardPageData } from "@/hooks/next-os/useNextOS";
import { formatCurrencyBRL } from "@/lib/nextos";

const today = new Date().toISOString().slice(0, 10);
const currentMonth = today.slice(0, 7);

function isOverdue(d) { return d && d < today; }
function isThisMonth(d) { return d && d.startsWith(currentMonth); }
function daysAgo(dateStr) {
  if (!dateStr) return 999;
  return Math.floor((Date.now() - new Date(dateStr + "T12:00:00")) / 86400000);
}

/* ── Stat Card ──────────────────────────────────────────────── */
const TONES = {
  pink:   { card: "border-next-pink/20 bg-next-pink/5",   icon: "bg-next-pink/15 text-next-pink",   val: "text-next-pink" },
  cyan:   { card: "border-next-cyan/20 bg-next-cyan/5",   icon: "bg-next-cyan/15 text-next-cyan",   val: "text-next-cyan" },
  purple: { card: "border-next-purple/20 bg-next-purple/5", icon: "bg-next-purple/15 text-next-purple", val: "text-next-purple" },
  green:  { card: "border-green-500/20 bg-green-500/5",   icon: "bg-green-500/15 text-green-400",   val: "text-green-400" },
  yellow: { card: "border-yellow-500/20 bg-yellow-500/5", icon: "bg-yellow-500/15 text-yellow-400", val: "text-yellow-400" },
  red:    { card: "border-red-500/20 bg-red-500/5",       icon: "bg-red-500/15 text-red-400",       val: "text-red-400" },
};

function StatCard({ icon: Icon, label, value, sub, color = "pink", to }) {
  const t = TONES[color] || TONES.pink;
  const inner = (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className={`relative rounded-2xl border p-5 ${t.card} ${to ? "cursor-pointer hover:brightness-110 transition-all" : ""}`}
    >
      <div className={`mb-3 flex h-9 w-9 items-center justify-center rounded-xl ${t.icon}`}>
        <Icon className="h-4 w-4" />
      </div>
      <p className={`text-2xl font-black ${t.val}`}>{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
      {sub && <p className="mt-1 text-[10px] text-muted-foreground/60">{sub}</p>}
    </motion.div>
  );
  return to ? <Link to={to}>{inner}</Link> : inner;
}

/* ── Alert Item ─────────────────────────────────────────────── */
function AlertItem({ icon: Icon, text, sub, to, level = "warn" }) {
  const colors = {
    warn: "border-yellow-500/20 bg-yellow-500/5 text-yellow-400",
    error: "border-red-500/20 bg-red-500/5 text-red-400",
    info: "border-next-cyan/20 bg-next-cyan/5 text-next-cyan",
  };
  const inner = (
    <div className={`flex items-start gap-3 rounded-xl border p-3 ${colors[level]}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold">{text}</p>
        {sub && <p className="text-[10px] opacity-70">{sub}</p>}
      </div>
      {to && <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-50" />}
    </div>
  );
  return to ? <Link to={to}>{inner}</Link> : inner;
}

/* ── Section wrapper ────────────────────────────────────────── */
function Section({ title, action, children }) {
  return (
    <div className="rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <h2 className="text-sm font-bold text-foreground">{title}</h2>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

/* ── Main ───────────────────────────────────────────────────── */
export default function OSDashboard() {
  const {
    clientes, contratos, ciclos, tarefas, pecas, financeiro, trabalhos,
    metrics, riskCycles, openTasks, latestPieces,
    isLoading, error, refetchAll, isFetching,
    getClienteById, getCycleById, humanMonthRef, currentMonthRef,
  } = useDashboardPageData();

  /* ── Extended metrics ──────────────────────────────────── */
  const ext = useMemo(() => {
    const ciclosAndamento = ciclos.filter((c) => c.status_do_ciclo === "em_andamento").length;
    const tarefasAtrasadas = tarefas.filter((t) => !["concluida", "cancelada"].includes(t.status) && isOverdue(t.prazo));
    const pecasProducao = pecas.filter((p) => !["publicado", "cancelado"].includes(p.status_da_peca));
    const pecasAprovacao = pecas.filter((p) => p.status_da_peca === "aguardando_aprovacao");

    const finMes = financeiro.filter((f) => isThisMonth(f.data_vencimento));
    const valorMesPrevisto = finMes.reduce((s, f) => s + Number(f.total_previsto || 0), 0);
    const valorMesRecebido = finMes.filter((f) => f.status_pagamento === "pago").reduce((s, f) => s + Number(f.total_previsto || 0), 0);
    const valorAtrasado = financeiro.filter((f) => f.status_pagamento !== "pago" && isOverdue(f.data_vencimento)).reduce((s, f) => s + Number(f.total_previsto || 0), 0);

    const proximosVenc = financeiro
      .filter((f) => f.status_pagamento !== "pago" && f.data_vencimento >= today && f.data_vencimento <= today.replace(/(\d{2})$/, (d) => String(Number(d) + 7).padStart(2, "0")))
      .sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))
      .slice(0, 5);

    // Clientes com mais tarefas abertas
    const taskCountByClient = {};
    tarefas.filter((t) => !["concluida", "cancelada"].includes(t.status)).forEach((t) => {
      if (t.cliente_id) taskCountByClient[t.cliente_id] = (taskCountByClient[t.cliente_id] || 0) + 1;
    });
    const topClientes = Object.entries(taskCountByClient)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, count]) => ({ cliente: getClienteById(id), count }));

    /* ── Alertas ─────────────────────────────────────────── */
    const alerts = [];

    // Tarefas atrasadas
    if (tarefasAtrasadas.length > 0) {
      alerts.push({ level: "error", icon: AlertTriangle, text: `${tarefasAtrasadas.length} tarefa${tarefasAtrasadas.length > 1 ? "s" : ""} atrasada${tarefasAtrasadas.length > 1 ? "s" : ""}`, sub: tarefasAtrasadas.slice(0, 2).map((t) => t.titulo).join(", "), to: "/os/tarefas" });
    }

    // Cobranças vencidas
    const cobVencidas = financeiro.filter((f) => f.status_pagamento !== "pago" && isOverdue(f.data_vencimento));
    if (cobVencidas.length > 0) {
      alerts.push({ level: "error", icon: DollarSign, text: `${cobVencidas.length} cobrança${cobVencidas.length > 1 ? "s" : ""} vencida${cobVencidas.length > 1 ? "s" : ""} em aberto`, sub: `Total: ${formatCurrencyBRL(cobVencidas.reduce((s, f) => s + Number(f.total_previsto || 0), 0))}`, to: "/os/financeiro" });
    }

    // Peças paradas há mais de 7 dias (sem atualização)
    const pecasParadas = pecas.filter((p) => !["publicado", "cancelado", "aprovado"].includes(p.status_da_peca) && daysAgo(p.updated_date) > 7);
    if (pecasParadas.length > 0) {
      alerts.push({ level: "warn", icon: Film, text: `${pecasParadas.length} peça${pecasParadas.length > 1 ? "s" : ""} sem atualização há mais de 7 dias`, sub: pecasParadas.slice(0, 2).map((p) => p.nome_peca).join(", "), to: "/os/pecas" });
    }

    // Ciclos ativos sem peças geradas
    const cicloIds = new Set(pecas.map((p) => p.ciclo_mensal_id));
    const ciclosSemPecas = ciclos.filter((c) => c.status_do_ciclo !== "concluido" && !cicloIds.has(c.id));
    if (ciclosSemPecas.length > 0) {
      alerts.push({ level: "warn", icon: RefreshCw, text: `${ciclosSemPecas.length} ciclo${ciclosSemPecas.length > 1 ? "s" : ""} ativo${ciclosSemPecas.length > 1 ? "s" : ""} sem peças`, sub: ciclosSemPecas.slice(0, 2).map((c) => c.nome_ciclo).join(", "), to: "/os/ciclos" });
    }

    // Contratos ativos sem ciclo no mês
    const cicloContratoIds = new Set(ciclos.filter((c) => c.mes_referencia === currentMonthRef).map((c) => c.contrato_id));
    const contratosSemCiclo = contratos.filter((c) => c.status_contrato === "ativo" && !cicloContratoIds.has(c.id));
    if (contratosSemCiclo.length > 0) {
      alerts.push({ level: "info", icon: FileText, text: `${contratosSemCiclo.length} contrato${contratosSemCiclo.length > 1 ? "s" : ""} ativo${contratosSemCiclo.length > 1 ? "s" : ""} sem ciclo em ${humanMonthRef(currentMonthRef)}`, sub: contratosSemCiclo.slice(0, 2).map((c) => c.nome_contrato).join(", "), to: "/os/contratos" });
    }

    return { ciclosAndamento, tarefasAtrasadas, pecasProducao, pecasAprovacao, valorMesPrevisto, valorMesRecebido, valorAtrasado, proximosVenc, topClientes, alerts };
  }, [clientes, contratos, ciclos, tarefas, pecas, financeiro, currentMonthRef, getClienteById, humanMonthRef]);

  if (isLoading) return <LoadingBlock heightClassName="h-64" />;
  if (error) return <ErrorBlock message="Não foi possível carregar o dashboard." onRetry={() => void refetchAll()} />;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">Visão Geral</h1>
          <p className="mt-1 text-sm text-muted-foreground">Painel executivo da operação · {new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        </div>
        <button type="button" onClick={() => void refetchAll()} disabled={isFetching}
          className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground hover:opacity-80 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Atualizar
        </button>
      </div>

      {/* ── Alertas ───────────────────────────────────────── */}
      {ext.alerts.length > 0 && (
        <div>
          <h2 className="mb-3 text-sm font-bold text-foreground flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-red-400" /> Alertas importantes
            <span className="rounded-full border border-red-500/20 bg-red-500/10 px-2 py-0.5 text-xs text-red-400">{ext.alerts.length}</span>
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {ext.alerts.map((a, i) => <AlertItem key={i} {...a} />)}
          </div>
        </div>
      )}

      {/* ── Cards — Operação ──────────────────────────────── */}
      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Operação</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <StatCard icon={Users} label="Clientes ativos" value={metrics.clientesAtivos} color="cyan" to="/os/clientes" />
          <StatCard icon={FileText} label="Contratos ativos" value={metrics.contratosAtivos} color="purple" to="/os/contratos" />
          <StatCard icon={RefreshCw} label="Ciclos em andamento" value={ext.ciclosAndamento} color="pink" to="/os/ciclos" />
          <StatCard icon={AlertCircle} label="Ciclos em risco" value={metrics.ciclosRisco} color="yellow" to="/os/ciclos" />
          <StatCard icon={CheckSquare} label="Tarefas pendentes" value={metrics.tarefasPendentes} color="green" to="/os/tarefas" />
          <StatCard icon={AlertTriangle} label="Tarefas atrasadas" value={ext.tarefasAtrasadas.length} color="red" to="/os/tarefas" />
          <StatCard icon={Film} label="Peças em produção" value={ext.pecasProducao.length} color="cyan" to="/os/pecas" />
          <StatCard icon={Clock} label="Aguardando aprovação" value={ext.pecasAprovacao.length} color="yellow" to="/os/pecas" />
        </div>
      </div>

      {/* ── Cards — Financeiro ────────────────────────────── */}
      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Financeiro — {humanMonthRef(currentMonthRef)}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard icon={DollarSign} label="Previsto a receber no mês" value={formatCurrencyBRL(ext.valorMesPrevisto)} color="purple" to="/os/financeiro" />
          <StatCard icon={TrendingUp} label="Recebido no mês" value={formatCurrencyBRL(ext.valorMesRecebido)} color="green" to="/os/financeiro" />
          <StatCard icon={TrendingDown} label="Em atraso" value={formatCurrencyBRL(ext.valorAtrasado)} color="red" to="/os/financeiro" />
        </div>
      </div>

      {/* ── Grid de seções ────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">

        {/* Ciclos em atenção */}
        <div className="xl:col-span-2">
          <Section title="Ciclos em atenção" action={<Link to="/os/ciclos" className="text-xs text-next-pink hover:text-foreground">Ver todos →</Link>}>
            {riskCycles.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum ciclo em atenção 🎉</p>
            ) : (
              <div className="space-y-3">
                {riskCycles.map((cycle) => {
                  const client = getClienteById(cycle.cliente_id);
                  return (
                    <div key={cycle.id} className="rounded-xl border border-border bg-secondary/50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-medium text-foreground">{cycle.nome_ciclo}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{client?.nome || "—"} · {humanMonthRef(cycle.mes_referencia)} · prazo {cycle.prazo_do_mes || "—"}</p>
                        </div>
                        <span className={`rounded-full border px-2 py-1 text-xs capitalize ${cycle.saude_do_ciclo === "critico" ? "border-red-500/20 bg-red-500/10 text-red-400" : "border-yellow-500/20 bg-yellow-500/10 text-yellow-400"}`}>{cycle.saude_do_ciclo}</span>
                      </div>
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-foreground/10">
                        <div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan" style={{ width: `${cycle.percentual_do_ciclo || 0}%` }} />
                      </div>
                      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                        <span>{cycle.status_do_ciclo?.replaceAll("_", " ")}</span>
                        <span>{cycle.tarefas_concluidas || 0}/{cycle.total_tarefas || 0} tarefas · {cycle.percentual_do_ciclo || 0}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Section>
        </div>

        {/* Próximos vencimentos */}
        <Section title="Próximos vencimentos (7 dias)" action={<Link to="/os/financeiro" className="text-xs text-next-pink hover:text-foreground">Ver todos →</Link>}>
          {ext.proximosVenc.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum vencimento nos próximos 7 dias.</p>
          ) : (
            <div className="space-y-2">
              {ext.proximosVenc.map((f) => {
                const cliente = getClienteById(f.cliente_id);
                return (
                  <div key={f.id} className="rounded-xl border border-border bg-secondary/50 p-3">
                    <p className="truncate text-xs font-medium text-foreground">{f.registro_financeiro}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{cliente?.nome || "—"}</p>
                    <div className="mt-1.5 flex justify-between text-xs">
                      <span className="text-muted-foreground">{f.data_vencimento}</span>
                      <span className="font-semibold text-foreground">{formatCurrencyBRL(f.total_previsto)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>

        {/* Tarefas abertas */}
        <Section title="Tarefas abertas recentes" action={<Link to="/os/tarefas" className="text-xs text-next-pink hover:text-foreground">Ver todos →</Link>}>
          {openTasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma tarefa pendente 🎉</p>
          ) : (
            <div className="space-y-2">
              {openTasks.map((task) => {
                const cycle = getCycleById(task.ciclo_mensal_id);
                const late = isOverdue(task.prazo);
                return (
                  <div key={task.id} className="rounded-xl border border-border bg-secondary/50 p-3">
                    <p className="text-xs font-medium text-foreground">{task.titulo}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{cycle?.nome_ciclo || "Sem ciclo"}</p>
                    <div className="mt-1.5 flex justify-between text-[10px]">
                      <span className="text-muted-foreground">{task.responsavel || "Sem responsável"}</span>
                      <span className={late ? "text-red-400 font-semibold" : "text-muted-foreground"}>{task.prazo || "Sem prazo"}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>

        {/* Clientes com mais tarefas abertas */}
        <Section title="Clientes com mais tarefas abertas" action={<Link to="/os/clientes" className="text-xs text-next-pink hover:text-foreground">Clientes →</Link>}>
          {ext.topClientes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma tarefa em aberto.</p>
          ) : (
            <div className="space-y-2">
              {ext.topClientes.map(({ cliente, count }, i) => (
                <div key={i} className="flex items-center justify-between rounded-xl border border-border bg-secondary/50 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-next-pink/20 text-[10px] font-bold text-next-pink">{i + 1}</div>
                    <p className="text-xs font-medium text-foreground">{cliente?.nome || "Sem nome"}</p>
                  </div>
                  <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[10px] text-muted-foreground">{count} tarefas</span>
                </div>
              ))}
            </div>
          )}
        </Section>

        {/* Fila editorial */}
        <div className="xl:col-span-3">
          <Section title="Fila editorial recente" action={<Link to="/os/pecas" className="text-xs text-next-pink hover:text-foreground">Abrir board →</Link>}>
            {latestPieces.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma peça cadastrada ainda.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {latestPieces.map((piece) => {
                  const cycle = getCycleById(piece.ciclo_mensal_id);
                  const STATUS_COLOR = {
                    briefing: "text-muted-foreground",
                    roteiro: "text-next-cyan",
                    producao: "text-next-purple",
                    revisao_interna: "text-yellow-400",
                    aguardando_aprovacao: "text-orange-400",
                    aprovado: "text-green-400",
                    publicado: "text-green-400",
                  };
                  return (
                    <div key={piece.id} className="rounded-xl border border-border bg-secondary/50 p-4">
                      <p className="text-sm font-semibold text-foreground">{piece.nome_peca}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{cycle?.nome_ciclo || "Sem ciclo"}</p>
                      <div className="mt-2 flex justify-between text-xs">
                        <span className="text-muted-foreground capitalize">{piece.tipo_de_peca?.replace(/_/g, " ") || "—"}</span>
                        <span className={`capitalize font-medium ${STATUS_COLOR[piece.status_da_peca] || "text-muted-foreground"}`}>{piece.status_da_peca?.replace(/_/g, " ") || "briefing"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}