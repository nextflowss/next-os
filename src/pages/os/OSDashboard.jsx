import { Link } from "react-router-dom";
import {
  AlertCircle,
  CheckSquare,
  DollarSign,
  FileText,
  Film,
  LayoutDashboard,
  TrendingUp,
  Users,
} from "lucide-react";
import { motion } from "framer-motion";

import { ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { useDashboardPageData } from "@/hooks/next-os/useNextOS";

const CARD_TONE_CLASSES = {
  pink: "from-next-pink/20 to-transparent border-next-pink/20",
  cyan: "from-next-cyan/20 to-transparent border-next-cyan/20",
  purple: "from-next-purple/20 to-transparent border-next-purple/20",
  green: "from-green-500/20 to-transparent border-green-500/20",
  yellow: "from-yellow-500/20 to-transparent border-yellow-500/20",
};

const ICON_TONE_CLASSES = {
  pink: "text-next-pink",
  cyan: "text-next-cyan",
  purple: "text-next-purple",
  green: "text-green-400",
  yellow: "text-yellow-400",
};

function StatCard({ icon: Icon, label, value, sub, color = "pink", to }) {
  const cardToneClass = CARD_TONE_CLASSES[color] || CARD_TONE_CLASSES.pink;
  const iconToneClass = ICON_TONE_CLASSES[color] || ICON_TONE_CLASSES.pink;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br p-5 ${cardToneClass}`}
    >
      <div className="mb-4 flex items-start justify-between">
        <div
          className={`flex h-10 w-10 items-center justify-center rounded-xl bg-foreground/10 ${iconToneClass}`}
        >
          <Icon className="h-5 w-5" />
        </div>

        {to ? (
          <Link
            to={to}
            className="text-xs text-foreground/40 transition-colors hover:text-foreground"
          >
            Ver →
          </Link>
        ) : null}
      </div>

      <div className="mb-1 text-3xl font-black text-foreground">{value}</div>
      <div className="text-sm text-foreground/60">{label}</div>
      {sub ? <div className="mt-1 text-xs text-foreground/30">{sub}</div> : null}
    </motion.div>
  );
}

export default function OSDashboard() {
  const {
    metrics,
    riskCycles,
    openTasks,
    latestPieces,
    trabalhos,
    isLoading,
    error,
    refetchAll,
    getClienteById,
    getCycleById,
    humanMonthRef,
  } = useDashboardPageData();

  if (isLoading) {
    return <LoadingBlock heightClassName="h-64" />;
  }

  if (error) {
    return (
      <ErrorBlock
        message="Não foi possível carregar o dashboard."
        onRetry={() => void refetchAll()}
      />
    );
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl sm:text-3xl font-black text-foreground">Dashboard Next OS</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Operação, editorial e receita no mesmo painel
        </p>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard
          icon={Users}
          label="Leads"
          value={metrics.leads}
          color="pink"
          to="/os/clientes"
        />
        <StatCard
          icon={TrendingUp}
          label="Clientes ativos"
          value={metrics.clientesAtivos}
          color="cyan"
          to="/os/clientes"
        />
        <StatCard
          icon={FileText}
          label="Contratos ativos"
          value={metrics.contratosAtivos}
          color="purple"
          to="/os/contratos"
        />
        <StatCard
          icon={AlertCircle}
          label="Ciclos em risco"
          value={metrics.ciclosRisco}
          color="yellow"
          to="/os/ciclos"
        />
        <StatCard
          icon={CheckSquare}
          label="Tarefas pendentes"
          value={metrics.tarefasPendentes}
          color="green"
          to="/os/tarefas"
        />
        <StatCard
          icon={Film}
          label="Peças publicadas"
          value={metrics.publicadas}
          color="cyan"
          to="/os/pecas"
        />
        <StatCard
          icon={DollarSign}
          label="Receita prevista"
          value={metrics.previstoFormatado}
          color="green"
          to="/os/financeiro"
        />
        <StatCard
          icon={LayoutDashboard}
          label="Trabalhos"
          value={trabalhos.length}
          color="purple"
          to="/os/trabalhos"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-6 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-foreground">Ciclos em atenção</h2>
            <Link
              to="/os/ciclos"
              className="text-sm text-next-pink transition-colors hover:text-foreground"
            >
              Ver todos →
            </Link>
          </div>

          {riskCycles.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum ciclo em atenção no momento.
            </p>
          ) : (
            <div className="space-y-3">
              {riskCycles.map((cycle) => {
                const client = getClienteById(cycle.cliente_id);

                return (
                  <div
                    key={cycle.id}
                    className="rounded-xl border border-border bg-secondary/50 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-foreground">{cycle.nome_ciclo}</p>
                        <p className="mt-1 text-xs text-foreground/40">
                          {client?.nome || "Cliente"} • {humanMonthRef(cycle.mes_referencia)} • prazo{" "}
                          {cycle.prazo_do_mes || "—"}
                        </p>
                      </div>

                      <span className="inline-flex items-center gap-1 rounded-full border border-yellow-500/20 bg-yellow-500/10 px-2 py-1 text-xs capitalize text-yellow-400">
                        <AlertCircle className="h-3 w-3" />
                        {" "}
                        {cycle.saude_do_ciclo}
                      </span>
                    </div>

                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-foreground/10">
                      <div
                        className="h-full bg-gradient-to-r from-next-pink to-next-cyan"
                        style={{ width: `${cycle.percentual_do_ciclo || 0}%` }}
                      />
                    </div>

                    <div className="mt-2 flex justify-between text-xs text-foreground/40">
                      <span>{cycle.status_do_ciclo?.replaceAll("_", " ")}</span>
                      <span>
                        {cycle.tarefas_concluidas || 0}/{cycle.total_tarefas || 0} tarefas
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-foreground">Tarefas abertas</h2>
            <Link
              to="/os/tarefas"
              className="text-sm text-next-pink transition-colors hover:text-foreground"
            >
              Ver todos →
            </Link>
          </div>

          {openTasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma tarefa pendente.</p>
          ) : (
            <div className="space-y-3">
              {openTasks.map((task) => {
                const cycle = getCycleById(task.ciclo_mensal_id);

                return (
                  <div
                    key={task.id}
                    className="rounded-xl border border-border bg-secondary/50 p-3"
                  >
                    <p className="text-sm font-medium text-foreground">{task.titulo}</p>
                    <p className="mt-1 text-xs text-foreground/40">
                      {cycle?.nome_ciclo || "Sem ciclo"}
                    </p>
                    <div className="mt-2 flex justify-between text-xs text-foreground/40">
                      <span>{task.responsavel || "Sem responsável"}</span>
                      <span>{task.prazo || "Sem prazo"}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-border bg-card p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-foreground">Fila editorial recente</h2>
          <Link
            to="/os/pecas"
            className="text-sm text-next-pink transition-colors hover:text-foreground"
          >
            Abrir board →
          </Link>
        </div>

        {latestPieces.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma peça cadastrada ainda.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {latestPieces.map((piece) => {
              const cycle = getCycleById(piece.ciclo_mensal_id);

              return (
                <div
                  key={piece.id}
                  className="rounded-xl border border-border bg-secondary/50 p-4"
                >
                  <p className="text-sm font-semibold text-foreground">{piece.nome_peca}</p>
                  <p className="mt-1 text-xs text-foreground/40">
                    {cycle?.nome_ciclo || "Sem ciclo"}
                  </p>
                  <div className="mt-3 flex justify-between text-xs text-foreground/40">
                    <span>{piece.tipo_de_peca || "—"}</span>
                    <span className="capitalize">
                      {piece.status_da_peca || "briefing"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}