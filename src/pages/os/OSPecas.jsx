import { useMemo, useState } from "react";
import { CalendarDays, Columns3, ExternalLink, FolderOpen, PackageOpen, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { PecaModal } from "@/features/os/pecas/PecaModal";
import { normalizePecaStatus, PECA_STATUS_OPTIONS } from "@/features/os/pecas/peca.schema";
import { RoteiroIAModal } from "@/features/os/roteiros/RoteiroIAModal";
import { getSavedRoteiros, saveRoteiros } from "@/features/os/roteiros/roteiroAgent";
import { usePecasPageData, useRecalculatePieceStatusMutation, useResponsibleDirectory, useResumePieceAutomaticStatusMutation, useTogglePublishedPecaMutation } from "@/hooks/next-os/useNextOS";
import { MetricGrid } from "@/components/os/MetricGrid";
import { hasExistingRoteiro } from "@/features/os/roteiros/roteiroState";
import { useAuth } from "@/lib/AuthContext";
import { safeErrorLog } from "@/lib/safe-error";
import { ResponsibleStatus } from "@/components/os/ResponsibleUserSelect";
import { EditorialCalendar } from "@/features/os/pecas/EditorialCalendar";
import { responsibleIdentity } from "@/lib/responsible-users";
import { getDeliverableProgress, safeExternalHref } from "@/features/os/pecas/deliverableProgress";
import { formatDateBR } from "@/lib/date-format";

const BOARD_STATUS_ORDER = ["producao", "revisao_interna", "aguardando_aprovacao", "aprovado", "publicado", "cancelado"];
const COLUMNS = PECA_STATUS_OPTIONS
  .filter(({ value }) => BOARD_STATUS_ORDER.includes(value))
  .map(({ value, label }) => ({ key: value, label }));

function boardStatusForPiece(piece) {
  const normalized = normalizePecaStatus(piece?.status_da_peca);
  if (["briefing", "roteiro"].includes(normalized)) return "producao";
  return BOARD_STATUS_ORDER.includes(normalized) ? normalized : "producao";
}

function bundleBoardStatus(pieces = []) {
  const active = pieces.filter((piece) => boardStatusForPiece(piece) !== "cancelado");
  if (active.length === 0) return "cancelado";
  const statuses = new Set(active.map(boardStatusForPiece));
  return BOARD_STATUS_ORDER.find((status) => status !== "cancelado" && statuses.has(status)) || "producao";
}

function pieceResponsibleKey(piece) {
  return piece.responsavel_id || (piece.responsavel ? `legacy:${piece.responsavel}` : "");
}

export default function OSPecas() {
  const { canPerform } = useAuth();
  const responsibleDirectory = useResponsibleDirectory("PecaConteudo").data || [];
  const [search, setSearch] = useState("");
  const [clienteFilter, setClienteFilter] = useState("todos");
  const [responsavelFilter, setResponsavelFilter] = useState("todos");
  const [selectedPeca, setSelectedPeca] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [roteiroModalOpen, setRoteiroModalOpen] = useState(false);
  const [selectedPecaForRoteiro, setSelectedPecaForRoteiro] = useState(null);
  const [selectedBundleKey, setSelectedBundleKey] = useState("");
  const [viewMode, setViewMode] = useState("board");

  const {
    pecas, ciclos, projetos, clientes, stats, isLoading, isFetching, error, refetchAll,
    getClienteById, getCicloById, getProjetoById, getConversaById, getConversaByPecaId,
  } = usePecasPageData();
  const togglePublishedMutation = useTogglePublishedPecaMutation();
  const recalculateStatus = useRecalculatePieceStatusMutation();
  const resumeAutomaticStatus = useResumePieceAutomaticStatusMutation();

  const today = new Date().toISOString().slice(0, 10);

  const activeClientes = useMemo(() => {
    const ids = new Set(pecas.map((p) => p.cliente_id || getCicloById(p.ciclo_mensal_id)?.cliente_id || getProjetoById(p.projeto_id)?.cliente_id).filter(Boolean));
    return clientes.filter((c) => ids.has(c.id));
  }, [pecas, clientes, getCicloById, getProjetoById]);

  const activeResponsaveis = useMemo(() => [...new Map(pecas.map((piece) => {
    const identity = responsibleIdentity(piece, responsibleDirectory);
    return [pieceResponsibleKey(piece), { value: pieceResponsibleKey(piece), label: identity.name }];
  }).filter(([value]) => value)).values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")), [pecas, responsibleDirectory]);

  const filteredPecas = useMemo(() => pecas.filter((p) => {
    const ciclo = getCicloById(p.ciclo_mensal_id);
    const projeto = getProjetoById(p.projeto_id);
    const clienteId = p.cliente_id || ciclo?.cliente_id || projeto?.cliente_id;
    const matchSearch = !search || p.nome_peca?.toLowerCase().includes(search.toLowerCase()) || p.tema_titulo?.toLowerCase().includes(search.toLowerCase());
    const matchCliente = clienteFilter === "todos" || clienteId === clienteFilter;
    const matchResponsavel = responsavelFilter === "todos" || pieceResponsibleKey(p) === responsavelFilter;
    return matchSearch && matchCliente && matchResponsavel;
  }), [pecas, search, clienteFilter, responsavelFilter, getCicloById]);

  const bundles = useMemo(() => {
    const map = new Map();
    for (const peca of filteredPecas) {
      const ciclo = getCicloById(peca.ciclo_mensal_id);
      const projeto = getProjetoById(peca.projeto_id);
      const cliente = getClienteById(peca.cliente_id || ciclo?.cliente_id || projeto?.cliente_id);
      const key = ciclo?.id ? `cycle:${ciclo.id}` : projeto?.id ? `project:${projeto.id}` : `other:${cliente?.id || peca.cliente_id || "sem-contexto"}`;
      if (!map.has(key)) {
        map.set(key, { key, ciclo, projeto, cliente, pieces: [] });
      }
      map.get(key).pieces.push(peca);
    }
    return [...map.values()].map((bundle) => ({
      ...bundle,
      pieces: bundle.pieces.sort((a, b) => Number(a.ordem_da_peca || 0) - Number(b.ordem_da_peca || 0)),
      status: bundleBoardStatus(bundle.pieces),
    }));
  }, [filteredPecas, getCicloById, getProjetoById, getClienteById]);

  const grouped = useMemo(() => {
    const map = Object.fromEntries(COLUMNS.map((col) => [col.key, []]));
    for (const bundle of bundles) {
      const key = COLUMNS.some((col) => col.key === bundle.status) ? bundle.status : "producao";
      map[key].push(bundle);
    }
    return map;
  }, [bundles]);

  const selectedBundle = useMemo(() => bundles.find((bundle) => bundle.key === selectedBundleKey) || null, [bundles, selectedBundleKey]);

  const handleCreate = () => { setSelectedPeca(null); setModalOpen(true); };
  const handleCreateAtDate = (date) => { setSelectedPeca({ data_publicacao_prevista: date }); setModalOpen(true); };
  const handleEdit = (peca) => { setSelectedPeca(peca); setModalOpen(true); };
  const handleModalChange = (open) => { setModalOpen(open); if (!open) setSelectedPeca(null); };
  const handleTogglePublished = async (peca) => { await togglePublishedMutation.mutateAsync(peca); };
  const handleOpenRoteiro = (peca) => {
    // Se houver roteiro salvo no backend mas não no localStorage, sincronize
    if (peca.roteiros_ia && !getSavedRoteiros(peca.id)) {
      try {
        const data = JSON.parse(peca.roteiros_ia);
        saveRoteiros(peca.id, data);
      } catch (e) {
        console.error("Erro ao sincronizar roteiro da peca", safeErrorLog(e, "Sincronizacao de roteiro indisponivel."));
      }
    }
    setSelectedPecaForRoteiro(peca);
    setRoteiroModalOpen(true);
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">Entregáveis</h1>
          <p className="text-sm text-muted-foreground">Entregáveis do ciclo · produção, aprovação e publicação</p>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => void refetchAll()} disabled={isFetching}
            className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground transition-colors hover:opacity-80">
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </button>
          {canPerform("create", "PecaConteudo") ? <button type="button" onClick={handleCreate}
            className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90">
            <Plus className="h-4 w-4" /> Novo entregável
          </button> : null}
        </div>
      </div>

      <MetricGrid className="sm:grid-cols-4" items={[
          { label: "Total de entregáveis", value: stats.total },
          { label: "Publicadas", value: stats.publicadas },
          { label: "Aguardando aprovação", value: stats.aprovacao },
          { label: "Em produÃ§Ã£o", value: stats.producao },
        ]} />

      {/* Filters */}
      <div className="mb-5 flex flex-col gap-3 xl:flex-row">
        <div className="relative flex-1">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/30" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar peça ou tema..." className="w-full rounded-xl border border-border bg-card py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none" />
        </div>
        <select value={clienteFilter} onChange={(e) => setClienteFilter(e.target.value)} className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground w-full xl:w-auto">
          <option value="todos">Todos os clientes</option>
          {activeClientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
        <select value={responsavelFilter} onChange={(e) => setResponsavelFilter(e.target.value)} className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground w-full xl:w-auto">
          <option value="todos">Todos os responsáveis</option>
          <option value="">Sem responsável</option>
          {activeResponsaveis.map((owner) => <option key={owner.value} value={owner.value}>{owner.label}</option>)}
        </select>
        {(search || clienteFilter !== "todos" || responsavelFilter !== "todos") && (
          <button type="button" onClick={() => { setSearch(""); setClienteFilter("todos"); setResponsavelFilter("todos"); }} className="rounded-xl border border-border px-4 py-2.5 text-sm text-foreground/60 hover:text-foreground">
            Limpar filtros
          </button>
        )}
      </div>

      <div className="mb-5 flex w-full rounded-xl border border-border bg-card p-1 sm:w-fit" aria-label="Visualização das peças">
        <button type="button" onClick={() => setViewMode("board")} aria-pressed={viewMode === "board"} className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors sm:flex-none ${viewMode === "board" ? "bg-next-pink text-white" : "text-muted-foreground hover:text-foreground"}`}>
          <Columns3 className="h-4 w-4" /> Board
        </button>
        <button type="button" onClick={() => setViewMode("calendar")} aria-pressed={viewMode === "calendar"} className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors sm:flex-none ${viewMode === "calendar" ? "bg-next-pink text-white" : "text-muted-foreground hover:text-foreground"}`}>
          <CalendarDays className="h-4 w-4" /> Calendário
        </button>
      </div>

      {isLoading ? <LoadingBlock /> : error ? (
        <ErrorBlock message="Não foi possível carregar as peças." onRetry={() => void refetchAll()} />
      ) : viewMode === "calendar" ? (
        <EditorialCalendar
          pecas={filteredPecas}
          getClienteById={getClienteById}
          getCicloById={getCicloById}
          responsibleDirectory={responsibleDirectory}
          onEdit={handleEdit}
          onCreateAtDate={handleCreateAtDate}
          canCreate={canPerform("create", "PecaConteudo")}
        />
      ) : pecas.length === 0 ? <EmptyBlock message="Nenhum entregável cadastrado ainda." /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((column) => (
            <div key={column.key} className="rounded-2xl border border-border bg-card p-4">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-bold text-foreground">{column.label}</h2>
                <span className="text-xs text-muted-foreground">{grouped[column.key]?.length || 0}</span>
              </div>
              <div className="min-h-24 space-y-3">
                {(grouped[column.key] || []).map((bundle) => {
                  const done = bundle.pieces.filter((piece) => ["aprovado", "publicado"].includes(boardStatusForPiece(piece))).length;
                  const overdue = bundle.pieces.filter((piece) => piece.prazo && piece.prazo < today && !["aprovado", "publicado", "cancelado"].includes(boardStatusForPiece(piece))).length;
                  const dueDates = bundle.pieces.map((piece) => piece.prazo).filter(Boolean).sort();
                  const dueDate = dueDates.at(-1) || "";
                  const contextName = bundle.ciclo?.nome_ciclo || bundle.projeto?.nome_projeto || "Sem contexto operacional";
                  return (
                    <button
                      type="button"
                      key={bundle.key}
                      onClick={() => setSelectedBundleKey(bundle.key)}
                      className={`w-full rounded-xl border bg-secondary p-3 text-left transition hover:border-next-pink/30 hover:bg-foreground/[0.03] ${overdue ? "border-red-500/30" : "border-border"}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <PackageOpen className="h-4 w-4 shrink-0 text-next-pink" />
                            <p className="truncate text-sm font-semibold text-foreground">{bundle.cliente?.nome || "Sem cliente"}</p>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{contextName}</p>
                        </div>
                        <span className="shrink-0 rounded-full border border-next-pink/20 bg-next-pink/10 px-2 py-0.5 text-[10px] font-semibold text-next-pink">{bundle.pieces.length} entregável(is)</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <span>{done}/{bundle.pieces.length} finalizados</span>
                        {dueDate ? <span>{formatDateBR(dueDate)}</span> : null}
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border/70">
                        <div className="h-full rounded-full bg-next-cyan transition-all" style={{ width: `${bundle.pieces.length ? Math.round((done / bundle.pieces.length) * 100) : 0}%` }} />
                      </div>
                      {overdue ? <p className="mt-2 text-[11px] font-semibold text-red-400">{overdue} com prazo vencido</p> : null}
                      <p className="mt-3 text-[11px] font-semibold text-next-cyan">Abrir grupo de entregáveis</p>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <PecaModal
        open={modalOpen}
        onOpenChange={handleModalChange}
        peca={selectedPeca}
        ciclos={ciclos}
        projetos={projetos}
        clientes={clientes}
      />

      <RoteiroIAModal
        open={roteiroModalOpen}
        onOpenChange={(open) => { setRoteiroModalOpen(open); if (!open) setSelectedPecaForRoteiro(null); }}
        peca={selectedPecaForRoteiro}
        clienteId={selectedPecaForRoteiro ? (selectedPecaForRoteiro.cliente_id || getCicloById(selectedPecaForRoteiro.ciclo_mensal_id)?.cliente_id || getProjetoById(selectedPecaForRoteiro.projeto_id)?.cliente_id || "") : ""}
        cicloId={selectedPecaForRoteiro?.ciclo_mensal_id || ""}
        activeConversaId={selectedPecaForRoteiro ? (selectedPecaForRoteiro.roteiro_conversa_id || getConversaByPecaId(selectedPecaForRoteiro.id)?.id || null) : null}
        onRoteirosSalvos={() => void refetchAll()}
        clienteNome={selectedPecaForRoteiro ? (getClienteById(selectedPecaForRoteiro.cliente_id || getCicloById(selectedPecaForRoteiro.ciclo_mensal_id)?.cliente_id || getProjetoById(selectedPecaForRoteiro.projeto_id)?.cliente_id)?.nome || "") : ""}
        cicloNome={selectedPecaForRoteiro ? (getCicloById(selectedPecaForRoteiro.ciclo_mensal_id)?.nome_ciclo || getProjetoById(selectedPecaForRoteiro.projeto_id)?.nome_projeto || "") : ""}
      />
    </div>
  );
}
