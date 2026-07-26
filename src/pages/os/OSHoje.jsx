// @ts-nocheck
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import {
  AlertTriangle,
  CheckSquare,
  Clock,
  DollarSign,
  ExternalLink,
  Film,
  RefreshCw,
  UserX,
} from "lucide-react";
import { formatCurrencyBRL } from "@/lib/nextos";
import { normalizePecaStatusRecord } from "@/features/os/pecas/peca.schema";

const today = new Date().toISOString().slice(0, 10);

function isToday(dateStr) { return dateStr === today; }
function isOverdue(dateStr) { return dateStr && dateStr < today; }

const PRIORIDADE_BADGE = {
  urgente: "border-red-500/20 bg-red-500/10 text-red-400",
  alta: "border-orange-500/20 bg-orange-500/10 text-orange-400",
  normal: "border-border bg-secondary text-muted-foreground",
  baixa: "border-border bg-secondary text-muted-foreground",
};

const STATUS_BADGE = {
  pendente: "border-border text-muted-foreground",
  em_andamento: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  revisao: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  aguardando_aprovacao: "border-next-purple/20 bg-next-purple/10 text-next-purple",
  revisao_interna: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  concluida: "border-green-500/20 bg-green-500/10 text-green-400",
  atrasado: "border-red-500/20 bg-red-500/10 text-red-400",
  pendente_pag: "border-orange-500/20 bg-orange-500/10 text-orange-400",
};

function useHojeData() {
  return useQuery({
    queryKey: ["hoje-data"],
    queryFn: async () => {
      const [tarefas, pecas, financeiro, clientes, ciclos, contratos] = await Promise.all([
        base44.entities.Tarefa.list("prazo", 500),
        base44.entities.PecaConteudo.list("-updated_date", 500),
        base44.entities.Financeiro.list("data_vencimento", 500),
        base44.entities.Cliente.list("-created_date", 500),
        base44.entities.CicloMensal.list("-created_date", 500),
        base44.entities.Contrato.list("-created_date", 500),
      ]);
      return { tarefas: tarefas.filter((item) => item.arquivado !== true), pecas: pecas.filter((item) => item.arquivado !== true).map(normalizePecaStatusRecord), financeiro: financeiro.filter((item) => item.arquivado !== true), clientes: clientes.filter((item) => item.arquivado !== true), ciclos: ciclos.filter((item) => item.arquivado !== true), contratos: contratos.filter((item) => item.arquivado !== true) };
    },
    staleTime: 60_000,
  });
}

export default function OSHoje() {
  const { data, isLoading, refetch, isFetching } = useHojeData();

  const sections = useMemo(() => {
    if (!data) return null;
    const { tarefas, pecas, financeiro, clientes, ciclos, contratos } = data;

    const clienteMap = Object.fromEntries(clientes.map((c) => [c.id, c]));

    const tarefasHoje = tarefas.filter((t) => isToday(t.prazo) && !["concluida", "cancelada"].includes(t.status));
    const tarefasAtrasadas = tarefas.filter((t) => isOverdue(t.prazo) && !["concluida", "cancelada"].includes(t.status));
    const tarefasSemResponsavel = tarefas.filter((t) => !t.responsavel && !["concluida", "cancelada"].includes(t.status));

    const pecasRevisao = pecas.filter((p) => p.status_da_peca === "revisao_interna");
    const pecasAprovacao = pecas.filter((p) => p.status_da_peca === "aguardando_aprovacao");

    const cobrancasHoje = financeiro.filter((f) => isToday(f.data_vencimento) && f.status_pagamento !== "pago");
    const cobrancasAtrasadas = financeiro.filter((f) => isOverdue(f.data_vencimento) && f.status_pagamento !== "pago");

    const ciclosAtencao = ciclos.filter((c) => ["atencao", "critico"].includes(c.saude_do_ciclo) && c.status_do_ciclo !== "concluido");

    return {
      tarefasHoje,
      tarefasAtrasadas,
      tarefasSemResponsavel,
      pecasRevisao,
      pecasAprovacao,
      cobrancasHoje,
      cobrancasAtrasadas,
      ciclosAtencao,
      clienteMap,
    };
  }, [data]);

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">Hoje</h1>
          <p className="text-sm text-muted-foreground">
            Visão operacional do dia · {new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground hover:opacity-80 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          Atualizar
        </button>
      </div>

      {isLoading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" />
        </div>
      ) : !sections ? null : (
        <div className="space-y-6">
          {/* Summary pills */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <SummaryPill label="Tarefas hoje" value={sections.tarefasHoje.length} color="text-next-cyan" />
            <SummaryPill label="Atrasadas" value={sections.tarefasAtrasadas.length} color="text-red-400" />
            <SummaryPill label="Cobranças vencendo" value={sections.cobrancasHoje.length} color="text-yellow-400" />
            <SummaryPill label="Cobranças atrasadas" value={sections.cobrancasAtrasadas.length} color="text-red-400" />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* Tarefas com vencimento hoje */}
            <Section
              icon={<CheckSquare className="h-4 w-4 text-next-cyan" />}
              title="Tarefas com vencimento hoje"
              count={sections.tarefasHoje.length}
              emptyMsg="Nenhuma tarefa vence hoje 🎉"
            >
              {sections.tarefasHoje.map((t) => (
                <TarefaRow key={t.id} item={t} clienteMap={sections.clienteMap} />
              ))}
            </Section>

            {/* Tarefas atrasadas */}
            <Section
              icon={<AlertTriangle className="h-4 w-4 text-red-400" />}
              title="Tarefas atrasadas"
              count={sections.tarefasAtrasadas.length}
              accent="border-red-500/20"
              emptyMsg="Sem tarefas atrasadas 🎉"
            >
              {sections.tarefasAtrasadas.map((t) => (
                <TarefaRow key={t.id} item={t} clienteMap={sections.clienteMap} showDaysLate />
              ))}
            </Section>

            {/* Peças em revisão */}
            <Section
              icon={<Film className="h-4 w-4 text-yellow-400" />}
              title="Peças em revisão interna"
              count={sections.pecasRevisao.length}
              emptyMsg="Nenhuma peça em revisão"
            >
              {sections.pecasRevisao.map((p) => (
                <PecaRow key={p.id} item={p} clienteMap={sections.clienteMap} />
              ))}
            </Section>

            {/* Peças aguardando aprovação */}
            <Section
              icon={<Clock className="h-4 w-4 text-next-purple" />}
              title="Aguardando aprovação do cliente"
              count={sections.pecasAprovacao.length}
              accent="border-next-purple/20"
              emptyMsg="Nenhuma peça aguardando aprovação"
            >
              {sections.pecasAprovacao.map((p) => (
                <PecaRow key={p.id} item={p} clienteMap={sections.clienteMap} />
              ))}
            </Section>

            {/* Cobranças vencendo hoje */}
            <Section
              icon={<DollarSign className="h-4 w-4 text-yellow-400" />}
              title="Cobranças vencendo hoje"
              count={sections.cobrancasHoje.length}
              emptyMsg="Nenhuma cobrança vence hoje"
            >
              {sections.cobrancasHoje.map((f) => (
                <FinanceiroRow key={f.id} item={f} clienteMap={sections.clienteMap} />
              ))}
            </Section>

            {/* Cobranças atrasadas */}
            <Section
              icon={<AlertTriangle className="h-4 w-4 text-red-400" />}
              title="Cobranças atrasadas"
              count={sections.cobrancasAtrasadas.length}
              accent="border-red-500/20"
              emptyMsg="Sem cobranças atrasadas 🎉"
            >
              {sections.cobrancasAtrasadas.map((f) => (
                <FinanceiroRow key={f.id} item={f} clienteMap={sections.clienteMap} showDaysLate />
              ))}
            </Section>

            {/* Tarefas sem responsável */}
            <Section
              icon={<UserX className="h-4 w-4 text-orange-400" />}
              title="Tarefas sem responsável"
              count={sections.tarefasSemResponsavel.length}
              emptyMsg="Todas as tarefas têm responsável ✅"
            >
              {sections.tarefasSemResponsavel.map((t) => (
                <TarefaRow key={t.id} item={t} clienteMap={sections.clienteMap} />
              ))}
            </Section>

            {/* Ciclos em atenção */}
            <Section
              icon={<RefreshCw className="h-4 w-4 text-next-pink" />}
              title="Ciclos que precisam de atenção"
              count={sections.ciclosAtencao.length}
              accent="border-next-pink/20"
              emptyMsg="Todos os ciclos estão saudáveis ✅"
            >
              {sections.ciclosAtencao.map((c) => (
                <CicloRow key={c.id} item={c} clienteMap={sections.clienteMap} />
              ))}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Sub-components ─────────────────────────────────────────── */

function SummaryPill({ label, value, color }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-black ${color}`}>{value}</p>
    </div>
  );
}

function Section({ icon, title, count, children, emptyMsg, accent = "" }) {
  return (
    <div className={`rounded-2xl border ${accent || "border-border"} bg-card`}>
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        {icon}
        <h2 className="flex-1 text-sm font-bold text-foreground">{title}</h2>
        <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-xs text-muted-foreground">{count}</span>
      </div>
      <div className="divide-y divide-border">
        {count === 0 ? (
          <p className="px-4 py-4 text-sm text-muted-foreground">{emptyMsg}</p>
        ) : children}
      </div>
    </div>
  );
}

function daysDiff(dateStr) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T12:00:00`);
  return Math.round((d - new Date()) / 86400000);
}

function TarefaRow({ item, clienteMap, showDaysLate }) {
  const cliente = clienteMap[item.cliente_id];
  const diff = daysDiff(item.prazo);
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-foreground/[0.02]">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{item.titulo}</p>
        <p className="text-xs text-muted-foreground">{cliente?.nome || "Sem cliente"} · {item.responsavel || <span className="text-orange-400">Sem responsável</span>}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {item.prioridade && item.prioridade !== "normal" && (
            <span className={`rounded-full border px-2 py-0.5 text-[10px] capitalize ${PRIORIDADE_BADGE[item.prioridade] || ""}`}>{item.prioridade}</span>
          )}
          <span className={`rounded-full border px-2 py-0.5 text-[10px] capitalize ${STATUS_BADGE[item.status] || "border-border text-muted-foreground"}`}>{item.status?.replace(/_/g, " ")}</span>
          {showDaysLate && diff !== null && diff < 0 && (
            <span className="rounded-full border border-red-500/20 bg-red-500/10 px-2 py-0.5 text-[10px] text-red-400">{Math.abs(diff)}d de atraso</span>
          )}
          {item.prazo && <span className="text-[10px] text-muted-foreground">{item.prazo}</span>}
        </div>
      </div>
      <Link to="/os/tarefas" className="shrink-0 rounded-lg border border-border p-1.5 text-muted-foreground hover:text-foreground">
        <ExternalLink className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

function PecaRow({ item, clienteMap }) {
  const cliente = clienteMap[item.cliente_id];
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-foreground/[0.02]">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{item.nome_peca}</p>
        <p className="text-xs text-muted-foreground">{cliente?.nome || "Sem cliente"} · {item.responsavel || "Sem responsável"}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          <span className={`rounded-full border px-2 py-0.5 text-[10px] capitalize ${STATUS_BADGE[item.status_da_peca] || "border-border text-muted-foreground"}`}>
            {item.status_da_peca?.replace(/_/g, " ")}
          </span>
          {item.prazo && <span className="text-[10px] text-muted-foreground">{item.prazo}</span>}
        </div>
      </div>
      <Link to="/os/pecas" className="shrink-0 rounded-lg border border-border p-1.5 text-muted-foreground hover:text-foreground">
        <ExternalLink className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

function FinanceiroRow({ item, clienteMap, showDaysLate }) {
  const cliente = clienteMap[item.cliente_id];
  const diff = daysDiff(item.data_vencimento);
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-foreground/[0.02]">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{item.registro_financeiro}</p>
        <p className="text-xs text-muted-foreground">{cliente?.nome || "Sem cliente"}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          <span className="text-sm font-semibold text-foreground">{formatCurrencyBRL(item.total_previsto)}</span>
          {showDaysLate && diff !== null && diff < 0 && (
            <span className="rounded-full border border-red-500/20 bg-red-500/10 px-2 py-0.5 text-[10px] text-red-400">{Math.abs(diff)}d de atraso</span>
          )}
          {item.data_vencimento && <span className="text-[10px] text-muted-foreground">Vence: {item.data_vencimento}</span>}
        </div>
      </div>
      <Link to="/os/financeiro" className="shrink-0 rounded-lg border border-border p-1.5 text-muted-foreground hover:text-foreground">
        <ExternalLink className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

function CicloRow({ item, clienteMap }) {
  const cliente = clienteMap[item.cliente_id];
  const SAUDE = {
    atencao: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
    critico: "border-red-500/20 bg-red-500/10 text-red-400",
  };
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-foreground/[0.02]">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{item.nome_ciclo}</p>
        <p className="text-xs text-muted-foreground">{cliente?.nome || "Sem cliente"} · prazo {item.prazo_do_mes || "—"}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          <span className={`rounded-full border px-2 py-0.5 text-[10px] capitalize ${SAUDE[item.saude_do_ciclo] || "border-border text-muted-foreground"}`}>{item.saude_do_ciclo}</span>
          <span className="text-[10px] text-muted-foreground">{item.percentual_do_ciclo || 0}% concluído</span>
        </div>
      </div>
      <Link to="/os/ciclos" className="shrink-0 rounded-lg border border-border p-1.5 text-muted-foreground hover:text-foreground">
        <ExternalLink className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
