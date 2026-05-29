// @ts-nocheck
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { AlertCircle, CheckCircle2, Clock, Filter, RefreshCw, XCircle } from "lucide-react";

const STATUS_BADGE = {
  executado: "border-green-500/20 bg-green-500/10 text-green-400",
  pendente: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  erro: "border-red-500/20 bg-red-500/10 text-red-400",
  cancelado: "border-border bg-secondary text-muted-foreground",
};

const STATUS_ICON = {
  executado: CheckCircle2,
  pendente: Clock,
  erro: AlertCircle,
  cancelado: XCircle,
};

const ORIGEM_BADGE = {
  ia: "border-next-pink/20 bg-next-pink/10 text-next-pink",
  automacao: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  manual_assistido: "border-next-purple/20 bg-next-purple/10 text-next-purple",
};

const ORIGEM_LABEL = {
  ia: "IA",
  automacao: "Automação",
  manual_assistido: "Manual Assistido",
};

const TIPO_LABEL = {
  criar_ciclo: "Criar Ciclo",
  gerar_pecas: "Gerar Peças",
  gerar_tarefas: "Gerar Tarefas",
  criar_cobranca: "Criar Cobrança",
  atualizar_status: "Atualizar Status",
  organizar_briefing: "Organizar Briefing",
  revisar_tarefa: "Revisar Tarefa",
  gerar_roteiro: "Gerar Roteiro",
  gerar_resumo: "Gerar Resumo",
  sugestao_prioridade: "Sugestão de Prioridade",
  analise_gargalo: "Análise de Gargalo",
  outro: "Outro",
};

function useRegistros() {
  return useQuery({
    queryKey: ["registro-ia"],
    queryFn: () => base44.entities.RegistroIA.list("-created_date", 500),
    staleTime: 30_000,
  });
}

export default function OSRegistroIA() {
  const { data: registros = [], isLoading, refetch, isFetching } = useRegistros();
  const [expandedId, setExpandedId] = useState(null);

  const [filtroData, setFiltroData] = useState("");
  const [filtroUsuario, setFiltroUsuario] = useState("");
  const [filtroEntidade, setFiltroEntidade] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [filtroOrigem, setFiltroOrigem] = useState("");

  const { usuarios, entidades } = useMemo(() => ({
    usuarios: [...new Set(registros.map((r) => r.usuario_solicitante).filter(Boolean))],
    entidades: [...new Set(registros.map((r) => r.entidade_afetada).filter(Boolean))],
  }), [registros]);

  const filtered = useMemo(() => {
    return registros.filter((r) => {
      const dataReg = r.created_date?.slice(0, 10) || "";
      if (filtroData && dataReg !== filtroData) return false;
      if (filtroUsuario && r.usuario_solicitante !== filtroUsuario) return false;
      if (filtroEntidade && r.entidade_afetada !== filtroEntidade) return false;
      if (filtroTipo && r.tipo_acao !== filtroTipo) return false;
      if (filtroStatus && r.status !== filtroStatus) return false;
      if (filtroOrigem && r.origem !== filtroOrigem) return false;
      return true;
    });
  }, [registros, filtroData, filtroUsuario, filtroEntidade, filtroTipo, filtroStatus, filtroOrigem]);

  const hasFilters = filtroData || filtroUsuario || filtroEntidade || filtroTipo || filtroStatus || filtroOrigem;
  const clearFilters = () => {
    setFiltroData(""); setFiltroUsuario(""); setFiltroEntidade("");
    setFiltroTipo(""); setFiltroStatus(""); setFiltroOrigem("");
  };

  const stats = useMemo(() => ({
    total: registros.length,
    executados: registros.filter((r) => r.status === "executado").length,
    pendentes: registros.filter((r) => r.status === "pendente").length,
    erros: registros.filter((r) => r.status === "erro").length,
  }), [registros]);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">Registro IA e Automações</h1>
          <p className="text-sm text-muted-foreground">Histórico completo de ações executadas por IA ou automações</p>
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

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Total de registros", value: stats.total, color: "text-foreground" },
          { label: "Executados", value: stats.executados, color: "text-green-400" },
          { label: "Pendentes", value: stats.pendentes, color: "text-yellow-400" },
          { label: "Erros", value: stats.erros, color: "text-red-400" },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className={`text-2xl font-black ${s.color}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Filtros */}
      <div className="mb-4 rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
          <Filter className="h-4 w-4 text-muted-foreground" />
          Filtros
          {hasFilters && (
            <button type="button" onClick={clearFilters} className="ml-auto text-xs text-next-pink hover:underline">
              Limpar filtros
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Data</label>
            <input type="date" value={filtroData} onChange={(e) => setFiltroData(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Origem</label>
            <select value={filtroOrigem} onChange={(e) => setFiltroOrigem(e.target.value)} className={inputClass}>
              <option value="">Todas</option>
              <option value="ia">IA</option>
              <option value="automacao">Automação</option>
              <option value="manual_assistido">Manual Assistido</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Tipo de Ação</label>
            <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} className={inputClass}>
              <option value="">Todos</option>
              {Object.entries(TIPO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Status</label>
            <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} className={inputClass}>
              <option value="">Todos</option>
              <option value="executado">Executado</option>
              <option value="pendente">Pendente</option>
              <option value="erro">Erro</option>
              <option value="cancelado">Cancelado</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Entidade</label>
            <select value={filtroEntidade} onChange={(e) => setFiltroEntidade(e.target.value)} className={inputClass}>
              <option value="">Todas</option>
              {entidades.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Usuário</label>
            <select value={filtroUsuario} onChange={(e) => setFiltroUsuario(e.target.value)} className={inputClass}>
              <option value="">Todos</option>
              {usuarios.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        </div>
      </div>

      <p className="mb-3 text-xs text-muted-foreground">
        {filtered.length} registro{filtered.length !== 1 ? "s" : ""} encontrado{filtered.length !== 1 ? "s" : ""}
        {hasFilters ? " (filtrado)" : ""}
      </p>

      {isLoading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">
          {hasFilters ? "Nenhum registro encontrado com esses filtros." : "Nenhum registro de IA ainda."}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((r) => {
            const StatusIcon = STATUS_ICON[r.status] || Clock;
            const isExpanded = expandedId === r.id;
            const dt = r.created_date ? new Date(r.created_date) : null;
            const statusTextColor = STATUS_BADGE[r.status]?.split(" ").find((c) => c.startsWith("text-")) || "text-muted-foreground";

            return (
              <div key={r.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : r.id)}
                  className="flex w-full items-start gap-3 px-4 py-4 text-left hover:bg-foreground/[0.02]"
                >
                  <StatusIcon className={`mt-0.5 h-4 w-4 flex-shrink-0 ${statusTextColor}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ORIGEM_BADGE[r.origem] || "border-border text-muted-foreground"}`}>
                        {ORIGEM_LABEL[r.origem] || r.origem}
                      </span>
                      <span className="text-xs font-semibold text-foreground">{TIPO_LABEL[r.tipo_acao] || r.tipo_acao}</span>
                      {r.entidade_afetada && <span className="text-xs text-muted-foreground">· {r.entidade_afetada}</span>}
                      {r.registro_nome && <span className="truncate text-xs text-foreground/70">· {r.registro_nome}</span>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-sm text-foreground/80">{r.descricao}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
                      {dt && <span>{dt.toLocaleDateString("pt-BR")} às {dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>}
                      {r.usuario_solicitante && <span>por {r.usuario_solicitante}</span>}
                      {r.precisa_aprovacao && (
                        <span className={`rounded-full border px-2 py-0.5 ${r.aprovado_por ? "border-green-500/20 bg-green-500/10 text-green-400" : "border-yellow-500/20 bg-yellow-500/10 text-yellow-400"}`}>
                          {r.aprovado_por ? `Aprovado por ${r.aprovado_por}` : "Aguardando aprovação"}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className={`mt-1 flex-shrink-0 rounded-full border px-2 py-0.5 text-[10px] capitalize ${STATUS_BADGE[r.status] || "border-border text-muted-foreground"}`}>
                    {r.status}
                  </span>
                </button>

                {isExpanded && (
                  <div className="space-y-3 border-t border-border bg-secondary/50 px-4 py-4">
                    {r.dados_antes && (
                      <div>
                        <p className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Dados Antes</p>
                        <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-border bg-card p-3 text-xs text-foreground/70">{r.dados_antes}</pre>
                      </div>
                    )}
                    {r.dados_depois && (
                      <div>
                        <p className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Dados Depois</p>
                        <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-border bg-card p-3 text-xs text-foreground/70">{r.dados_depois}</pre>
                      </div>
                    )}
                    {r.erro_detalhes && (
                      <div>
                        <p className="mb-1 text-[10px] uppercase tracking-wider text-red-400">Detalhes do Erro</p>
                        <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-400">{r.erro_detalhes}</pre>
                      </div>
                    )}
                    {r.observacoes && (
                      <div>
                        <p className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Observações</p>
                        <p className="text-sm text-foreground/70">{r.observacoes}</p>
                      </div>
                    )}
                    {r.registro_id && (
                      <p className="text-[10px] text-muted-foreground">
                        ID do registro: <span className="font-mono">{r.registro_id}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const inputClass = "w-full rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-foreground focus:border-next-pink/50 focus:outline-none";