import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { queryClientInstance } from "@/lib/query-client";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, ChevronDown, Columns3, Copy, ExternalLink, FolderOpen, PackageOpen, Plus, RefreshCw, X } from "lucide-react";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { PecaModal } from "@/features/os/pecas/PecaModal";
import { normalizePecaStatus, normalizePecaStatusRecord, PECA_STATUS_OPTIONS } from "@/features/os/pecas/peca.schema";
import { usePecasPageData, useResponsibleDirectory, useResumePieceAutomaticStatusMutation } from "@/hooks/next-os/useNextOS";
import { MetricGrid } from "@/components/os/MetricGrid";
import { useAuth } from "@/lib/AuthContext";
import { ResponsibleStatus } from "@/components/os/ResponsibleUserSelect";
import { EditorialCalendar } from "@/features/os/pecas/EditorialCalendar";
import { responsibleIdentity } from "@/lib/responsible-users";
import { getDeliverableGroupProgress, getDeliverableProgress, safeExternalHref } from "@/features/os/pecas/deliverableProgress";
import { formatDateBR } from "@/lib/date-format";
import { humanMonthRef } from "@/lib/nextos";
import { atualizarPeca, confirmarAprovacaoPeca, confirmarPublicacaoPeca } from "@/commands/producao/peca.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { clearCycleBundleDeepLink, cycleBundleKey, shouldAutoOpenCycleBundle } from "@/features/os/pecas/deliverablesNavigation";
import { driveService } from "@/services/drive/drive.service";
import { FilterDisclosure } from "@/components/os/FilterDisclosure";
import { clientDisplayAliases, clientDisplayName } from "@/lib/client-display";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

const BOARD_STATUS_ORDER = ["producao", "aguardando_aprovacao", "aprovado", "publicado", "cancelado"];
const COLUMNS = PECA_STATUS_OPTIONS
  .filter(({ value }) => BOARD_STATUS_ORDER.includes(value))
  .map(({ value, label }) => ({ key: value, label }));

function boardStatusForPiece(piece) {
  const normalized = normalizePecaStatus(piece?.status_da_peca);
  return BOARD_STATUS_ORDER.includes(normalized) ? normalized : "producao";
}

function bundleBoardStatus(pieces = []) {
  const active = pieces.filter((piece) => boardStatusForPiece(piece) !== "cancelado");
  if (active.length === 0) return "cancelado";
  const statuses = new Set(active.map(boardStatusForPiece));
  return BOARD_STATUS_ORDER.find((status) => status !== "cancelado" && statuses.has(status)) || "producao";
}

const BUNDLE_STATUS_META = {
  producao: { label: "Produção", className: "border-next-pink/30 bg-next-pink/15 text-next-pink" },
  aguardando_aprovacao: { label: "Aguardando cliente", className: "border-amber-400/30 bg-amber-400/15 text-amber-300" },
  aprovado: { label: "Aprovados", className: "border-next-cyan/30 bg-next-cyan/15 text-next-cyan" },
  publicado: { label: "Publicados", className: "border-emerald-400/30 bg-emerald-400/15 text-emerald-300" },
  cancelado: { label: "Cancelados", className: "border-border bg-card text-muted-foreground" },
};

function pieceStatusClassName(status) {
  return BUNDLE_STATUS_META[status]?.className || "border-border bg-card text-muted-foreground";
}

const COMPACT_PIECE_STATUS_LABELS = {
  producao: "Produção",
  aguardando_aprovacao: "Aguardando",
  aprovado: "Aprovado",
  publicado: "Publicado",
  cancelado: "Cancelado",
};

function driveFolderHref(folderId) {
  const value = String(folderId || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return safeExternalHref(value);
  return safeExternalHref(`https://drive.google.com/drive/folders/${encodeURIComponent(value)}`);
}

function PieceStatusControl({ status, disabled = false, canEdit = false, onChange, pieceName = "entregável" }) {
  const compactLabel = COMPACT_PIECE_STATUS_LABELS[status] || "Status";
  const fullLabel = PECA_STATUS_OPTIONS.find((item) => item.value === status)?.label || compactLabel;
  if (!canEdit) {
    return <span className={`inline-flex h-7 min-w-[6.8rem] shrink-0 items-center justify-center rounded-full border px-2 text-center text-[10px] font-semibold ${pieceStatusClassName(status)}`} title={fullLabel}>{compactLabel}</span>;
  }
  return (
    <details className="relative shrink-0" onClick={(event) => event.stopPropagation()}>
      <summary
        className={`flex h-7 min-w-[6.8rem] cursor-pointer list-none items-center justify-center gap-1 rounded-full border px-2 text-center text-[10px] font-semibold outline-none [&::-webkit-details-marker]:hidden ${pieceStatusClassName(status)} ${disabled ? "pointer-events-none opacity-60" : ""}`}
        aria-label={`Alterar status de ${pieceName}`}
        title={fullLabel}
      >
        <span>{compactLabel}</span><ChevronDown className="h-3 w-3 opacity-70" />
      </summary>
      <div className="absolute right-0 z-30 mt-1 min-w-[10.5rem] overflow-hidden rounded-xl border border-border bg-card p-1.5 shadow-2xl">
        {PECA_STATUS_OPTIONS.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              if (item.value !== status) void onChange(item.value);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition hover:bg-foreground/[0.05] ${item.value === status ? "text-next-cyan" : "text-foreground/80"}`}
          >
            <span>{item.label}</span>{item.value === status ? <span className="text-[9px]">Atual</span> : null}
          </button>
        ))}
      </div>
    </details>
  );
}

function bundleStatusDistribution(pieces = []) {
  const counts = Object.fromEntries(BOARD_STATUS_ORDER.map((status) => [status, 0]));
  for (const piece of pieces) counts[boardStatusForPiece(piece)] += 1;
  return BOARD_STATUS_ORDER
    .filter((status) => counts[status] > 0)
    .map((status) => ({ status, count: counts[status], ...BUNDLE_STATUS_META[status] }));
}

function pieceResponsibleKey(piece) {
  return piece.responsavel_id || (piece.responsavel ? `legacy:${piece.responsavel}` : "");
}

function compactBundleContext(bundle) {
  if (bundle?.projeto?.nome_projeto) return bundle.projeto.nome_projeto;
  const cycleName = String(bundle?.ciclo?.nome_ciclo || "").trim();
  const clientName = clientDisplayName(bundle?.cliente, "");
  const clientAliases = clientDisplayAliases(bundle?.cliente);
  const monthLabel = bundle?.ciclo?.mes_referencia ? humanMonthRef(bundle.ciclo.mes_referencia) : "";
  if (!cycleName) return monthLabel || "Sem contexto operacional";
  const normalizedCycle = cycleName.toLocaleLowerCase("pt-BR");
  const repeatsClient = [...clientAliases, clientName].filter(Boolean).some((name) => normalizedCycle.includes(String(name).toLocaleLowerCase("pt-BR")));
  const repeatsMonth = monthLabel && normalizedCycle.includes(monthLabel.toLocaleLowerCase("pt-BR"));
  if (repeatsClient || repeatsMonth) return monthLabel || "Ciclo mensal";
  return monthLabel ? `${cycleName} · ${monthLabel}` : cycleName;
}

export default function OSPecas() {
  const { canPerform } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const cycleFilter = searchParams.get("ciclo") || "";
  const projectFilter = searchParams.get("projeto") || "";
  const pieceDeepLink = searchParams.get("peca") || "";
  const autoOpenCycleBundle = shouldAutoOpenCycleBundle(searchParams);
  const responsibleDirectory = useResponsibleDirectory("PecaConteudo").data || [];
  const [search, setSearch] = useState("");
  const [clienteFilter, setClienteFilter] = useState("todos");
  const [responsavelFilter, setResponsavelFilter] = useState("todos");
  const [statusFilter, setStatusFilter] = useState("ativos");
  const [selectedPeca, setSelectedPeca] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedBundleKey, setSelectedBundleKey] = useState("");
  const [viewMode, setViewMode] = useState("board");
  const [reconcilingDriveLinks, setReconcilingDriveLinks] = useState(false);
  const statusSyncingRef = useRef(new Set());
  const reconciledBundleRef = useRef("");
  const queryClient = queryClientInstance;
  const resumeAutomaticStatus = useResumePieceAutomaticStatusMutation();

  const {
    pecas, ciclos, projetos, clientes, tarefas, stats, isLoading, isFetching, error, refetchAll, partialErrors, usingCachedPecas,
    getClienteById, getCicloById, getProjetoById,
  } = usePecasPageData();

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
    const matchStatus = statusFilter === "cancelado"
      ? boardStatusForPiece(p) === "cancelado"
      : boardStatusForPiece(p) !== "cancelado";
    const matchCycle = !cycleFilter || p.ciclo_mensal_id === cycleFilter;
    const matchProject = !projectFilter || p.projeto_id === projectFilter;
    return matchSearch && matchCliente && matchResponsavel && matchStatus && matchCycle && matchProject;
  }), [pecas, search, clienteFilter, responsavelFilter, statusFilter, cycleFilter, projectFilter, getCicloById, getProjetoById]);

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

  const visibleColumns = useMemo(() => (
    statusFilter === "cancelado"
      ? COLUMNS.filter((column) => column.key === "cancelado")
      : COLUMNS.filter((column) => column.key !== "cancelado")
  ), [statusFilter]);

  const selectedBundle = useMemo(() => bundles.find((bundle) => bundle.key === selectedBundleKey) || null, [bundles, selectedBundleKey]);
  const selectedBundleRoteirosUrl = useMemo(() => driveFolderHref(selectedBundle?.ciclo?.driveRoteirosFolderId), [selectedBundle]);

  useEffect(() => {
    if (!autoOpenCycleBundle || !cycleFilter) return;
    const key = cycleBundleKey(cycleFilter);
    if (!key || selectedBundleKey === key || !bundles.some((bundle) => bundle.key === key)) return;
    setViewMode("board");
    setSelectedBundleKey(key);
  }, [autoOpenCycleBundle, bundles, cycleFilter, selectedBundleKey]);

  useEffect(() => {
    if (!pieceDeepLink || !pecas.length) return;
    const piece = pecas.find((item) => String(item.id) === String(pieceDeepLink));
    if (!piece) return;
    setViewMode("board");
    if (piece.ciclo_mensal_id) setSelectedBundleKey(cycleBundleKey(piece.ciclo_mensal_id));
    setSelectedPeca(piece);
    setModalOpen(true);
  }, [pieceDeepLink, pecas]);

  useEffect(() => {
    if (!selectedBundle) return;
    const linkedPieces = selectedBundle.pieces.filter((piece) => safeExternalHref(piece.link_do_arquivo));
    if (!linkedPieces.length) return;
    const reconciliationKey = `${selectedBundle.key}:${linkedPieces.map((piece) => `${piece.id}:${piece.link_do_arquivo}`).join("|")}`;
    if (reconciledBundleRef.current === reconciliationKey) return;
    reconciledBundleRef.current = reconciliationKey;
    let cancelled = false;
    setReconcilingDriveLinks(true);
    void Promise.allSettled(linkedPieces.map((piece) => driveService.reconcileLinkedFile({ pecaId: piece.id })))
      .then(async (results) => {
        if (cancelled) return;
        const cleared = results.filter((result) => result.status === "fulfilled" && (result.value?.cleared || result.value?.linked === false)).length;
        if (cleared > 0) {
          toast.info(cleared === 1 ? "Um arquivo removido do Drive foi desvinculado." : `${cleared} arquivos removidos do Drive foram desvinculados.`);
          void refetchAll();
        }
      })
      .finally(() => {
        if (!cancelled) setReconcilingDriveLinks(false);
      });
    return () => { cancelled = true; };
  }, [selectedBundleKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeSelectedBundle = () => {
    reconciledBundleRef.current = "";
    setReconcilingDriveLinks(false);
    setSelectedBundleKey("");
    setViewMode("board");
    if (autoOpenCycleBundle || cycleFilter) {
      setSearchParams(clearCycleBundleDeepLink(searchParams), { replace: true });
    }
  };
  const selectedBundleGroups = useMemo(() => {
    if (!selectedBundle) return [];
    const labels = {
      reels: "Reels",
      video_curto: "Vídeos",
      storytelling: "Storytelling",
      criativo_campanha: "Criativos de campanha",
      video_institucional: "Vídeos institucionais",
      carrossel: "Carrosséis",
      arte_estatica: "Artes estáticas",
      stories: "Stories",
      capa: "Capas",
      thumbnail: "Thumbnails",
      foto: "Fotos",
      outro: "Outros",
    };
    const map = new Map();
    for (const piece of selectedBundle.pieces) {
      const key = piece.tipo_de_peca || "outro";
      if (!map.has(key)) map.set(key, { key, label: labels[key] || key.replaceAll("_", " "), pieces: [] });
      map.get(key).pieces.push(piece);
    }
    return [...map.values()].map((group) => ({
      ...group,
      progress: getDeliverableGroupProgress(group.pieces),
    }));
  }, [selectedBundle]);

  const handleCreate = () => { setSelectedPeca(null); setModalOpen(true); };
  const handleCreateAtDate = (date) => { setSelectedPeca({ data_publicacao_prevista: date }); setModalOpen(true); };
  const handleEdit = (peca) => { setSelectedPeca(peca); setModalOpen(true); };
  const handleRescheduleBatch = async (pieces, newDate, oldDate) => {
    const queryKey = nextOsKeys.pecas();
    const previous = queryClient.getQueryData(queryKey);
    const ids = new Set(pieces.map((piece) => piece.id));

    queryClient.setQueryData(queryKey, (current = []) => current.map((item) => (
      ids.has(item.id) ? { ...item, data_publicacao_prevista: newDate } : item
    )));

    try {
      await Promise.all(pieces.map(async (piece) => unwrapCommandResult(await atualizarPeca(piece.id, { data_publicacao_prevista: newDate }))));
      void queryClient.invalidateQueries({ queryKey });
      toast.success(`${pieces.length} entregável(is) reagendado(s) de ${formatDateBR(oldDate)} para ${formatDateBR(newDate)}.`);
    } catch (error) {
      if (previous) queryClient.setQueryData(queryKey, previous);
      toast.error(error?.message || "Não foi possível reagendar o lote editorial.");
      throw error;
    }
  };
  const handleModalChange = (open) => {
    setModalOpen(open);
    if (!open) {
      setSelectedPeca(null);
      if (pieceDeepLink) {
        const next = new URLSearchParams(searchParams);
        next.delete("peca");
        setSearchParams(next, { replace: true });
      }
    }
  };
  const handleQuickStatus = async (peca, nextStatus) => {
    const currentStatus = normalizePecaStatus(peca?.status_da_peca);
    if (!peca?.id || currentStatus === nextStatus || statusSyncingRef.current.has(peca.id)) return;

    const queryKey = nextOsKeys.pecas();
    const previous = queryClient.getQueryData(queryKey);
    statusSyncingRef.current.add(peca.id);

    queryClient.setQueryData(queryKey, (current = []) => current.map((item) => (
      item.id === peca.id
        ? normalizePecaStatusRecord({
            ...item,
            status_da_peca: nextStatus,
            publicado: nextStatus === "publicado",
            status_source: "manual",
          })
        : item
    )));

    try {
      const result = nextStatus === "aprovado"
        ? await confirmarAprovacaoPeca(peca.id)
        : nextStatus === "publicado"
          ? await confirmarPublicacaoPeca(peca.id)
          : await atualizarPeca(peca.id, { status_da_peca: nextStatus });
      const updated = unwrapCommandResult(result);
      queryClient.setQueryData(queryKey, (current = []) => current.map((item) => (
        item.id === peca.id ? normalizePecaStatusRecord({ ...item, ...updated }) : item
      )));
      for (const warning of result.meta?.warnings || []) toast.warning(warning);
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: nextOsKeys.ciclos() });
      toast.success("Status do entregável atualizado.");
    } catch (error) {
      if (previous) queryClient.setQueryData(queryKey, previous);
      toast.error(error?.message || "Não foi possível alterar o status do entregável.");
    } finally {
      statusSyncingRef.current.delete(peca.id);
    }
  };
  const handleCopyCaption = async (peca) => {
    const caption = String(peca?.legenda_pronta || "").trim();
    if (!caption) return;
    try {
      await navigator.clipboard.writeText(caption);
      toast.success("Legenda copiada.");
    } catch {
      toast.error("Não foi possível copiar a legenda.");
    }
  };

  return (
    <div className="os-page">
      <div className="os-page-header mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">Entregáveis</h1>
          <p className="text-sm text-muted-foreground">Entregáveis do ciclo · produção, aprovação e publicação</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3">
          <button type="button" onClick={() => void refetchAll()} disabled={isFetching}
            className="os-mobile-compact-action flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground transition-colors hover:opacity-80">
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </button>
          {canPerform("create", "PecaConteudo") ? <button type="button" aria-label="Novo entregável" title="Novo entregável" onClick={handleCreate}
            className="os-mobile-compact-action flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90">
            <Plus className="h-4 w-4" /> Novo
          </button> : null}
        </div>
      </div>

      <MetricGrid className="sm:grid-cols-2 lg:grid-cols-4" items={[
          { label: "Total de entregáveis", value: stats.total },
          { label: "Publicadas", value: stats.publicadas },
          { label: "Aguardando cliente", value: stats.aprovacao },
          { label: "Em produção", value: stats.producao },
        ]} />

      {!error && (partialErrors.length > 0 || usingCachedPecas) && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2.5 text-xs leading-relaxed text-amber-200">
          <p className="min-w-0 flex-1">
            {usingCachedPecas
              ? "Os entregáveis continuam visíveis a partir dos últimos dados carregados. A atualização está temporariamente indisponível."
              : `Entregáveis disponíveis. Alguns dados complementares não carregaram (${partialErrors.join(", ")}); informações de clientes ou ciclos podem estar incompletas.`}
          </p>
          <button type="button" onClick={() => void refetchAll()} disabled={isFetching}
            className="min-h-9 shrink-0 rounded-lg border border-amber-400/25 px-3 text-xs font-semibold text-amber-100 disabled:opacity-50">
            {isFetching ? "Atualizando..." : "Tentar atualizar"}
          </button>
        </div>
      )}

      {/* Busca principal + filtros avançados recolhíveis */}
      <div className="mb-5 space-y-2">
        <div className="relative">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/30" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar entregável ou tema..." className="w-full rounded-xl border border-border bg-card py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none" />
        </div>
        <FilterDisclosure
          activeCount={(clienteFilter !== "todos" ? 1 : 0) + (responsavelFilter !== "todos" ? 1 : 0) + (statusFilter === "cancelado" ? 1 : 0) + (cycleFilter ? 1 : 0) + (projectFilter ? 1 : 0)}
          onClear={() => {
            setClienteFilter("todos");
            setResponsavelFilter("todos");
            setStatusFilter("ativos");
            if (cycleFilter || projectFilter) {
              const next = new URLSearchParams(searchParams);
              next.delete("ciclo");
              next.delete("projeto");
              setSearchParams(next, { replace: true });
            }
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
              <option value="ativos">Todos, exceto cancelados</option>
              <option value="cancelado">Somente cancelados</option>
            </select>
            <select value={clienteFilter} onChange={(e) => setClienteFilter(e.target.value)} className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
              <option value="todos">Todos os clientes</option>
              {activeClientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
            <select value={responsavelFilter} onChange={(e) => setResponsavelFilter(e.target.value)} className="col-span-2 w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
              <option value="todos">Todos os responsáveis de referência</option>
              <option value="">Sem responsável</option>
              {activeResponsaveis.map((owner) => <option key={owner.value} value={owner.value}>{owner.label}</option>)}
            </select>
          </div>
          {cycleFilter || projectFilter ? <p className="mt-2 text-xs font-semibold text-next-cyan">{cycleFilter ? "Filtro do ciclo ativo." : "Filtro do projeto ativo."}</p> : null}
        </FilterDisclosure>
      </div>

      <div className="mb-4 flex w-full rounded-lg border border-border bg-card p-1 sm:w-fit" aria-label="Visualização dos entregáveis">
        <button type="button" onClick={() => setViewMode("board")} aria-pressed={viewMode === "board"} className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors sm:flex-none ${viewMode === "board" ? "bg-next-pink text-white" : "text-muted-foreground hover:text-foreground"}`}>
          <Columns3 className="h-4 w-4" /> Board
        </button>
        <button type="button" onClick={() => setViewMode("calendar")} aria-pressed={viewMode === "calendar"} className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors sm:flex-none ${viewMode === "calendar" ? "bg-next-pink text-white" : "text-muted-foreground hover:text-foreground"}`}>
          <CalendarDays className="h-4 w-4" /> Calendário
        </button>
      </div>

      {isLoading ? <LoadingBlock /> : error ? (
        <ErrorBlock
          message={[401, 403].includes(Number(error?.status ?? error?.response?.status ?? 0))
            ? "Não foi possível confirmar sua sessão ou permissão para ver os entregáveis. Entre novamente ou tente atualizar."
            : "Não foi possível carregar os entregáveis. Os registros não foram apagados; tente atualizar."}
          onRetry={() => void refetchAll()}
        />
      ) : viewMode === "calendar" ? (
        <EditorialCalendar
          pecas={filteredPecas}
          getClienteById={getClienteById}
          getCicloById={getCicloById}
          responsibleDirectory={responsibleDirectory}
          onEdit={handleEdit}
          onCreateAtDate={handleCreateAtDate}
          onRescheduleBatch={canPerform("update", "PecaConteudo") ? handleRescheduleBatch : undefined}
          canCreate={canPerform("create", "PecaConteudo")}
        />
      ) : pecas.length === 0 ? <EmptyBlock message="Nenhum entregável cadastrado ainda." /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {visibleColumns.map((column) => (
            <div key={column.key} className="os-delivery-column rounded-2xl border border-border bg-card p-4">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-sm font-bold text-foreground">{column.label}</h2>
                <span className="text-xs text-muted-foreground">{grouped[column.key]?.length || 0}</span>
              </div>
              <div className="min-h-24 space-y-3">
                {(grouped[column.key] || []).map((bundle) => {
                  const groupProgress = getDeliverableGroupProgress(bundle.pieces);
                  const statusDistribution = bundleStatusDistribution(bundle.pieces);
                  const activeDistribution = statusDistribution.filter((item) => item.status !== "cancelado");
                  const publishedCount = statusDistribution.find((item) => item.status === "publicado")?.count || 0;
                  const activeCount = bundle.pieces.filter((piece) => boardStatusForPiece(piece) !== "cancelado").length;
                  const fullyPublished = activeCount > 0 && publishedCount === activeCount;
                  const mixedStatuses = activeDistribution.length > 1;
                  const overdue = bundle.pieces.filter((piece) => piece.prazo && piece.prazo < today && !["aprovado", "publicado", "cancelado"].includes(boardStatusForPiece(piece))).length;
                  const dueDates = bundle.pieces.map((piece) => piece.prazo).filter(Boolean).sort();
                  const dueDate = dueDates.at(-1) || "";
                  const contextName = compactBundleContext(bundle);
                  return (
                    <button
                      type="button"
                      key={bundle.key}
                      onClick={() => setSelectedBundleKey(bundle.key)}
                      className={`os-delivery-bundle w-full rounded-xl border bg-secondary p-3 text-left transition hover:border-next-pink/30 hover:bg-foreground/[0.03] ${overdue ? "os-delivery-bundle--late border-red-500/30" : "border-border"}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <PackageOpen className="h-4 w-4 shrink-0 text-next-pink" />
                            <p className="truncate text-sm font-semibold text-foreground">{clientDisplayName(bundle.cliente, "Sem cliente")}</p>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{contextName}</p>
                        </div>
                        <span className="shrink-0 rounded-full border border-next-pink/20 bg-next-pink/10 px-2 py-0.5 text-[10px] font-semibold text-next-pink">{bundle.pieces.length} entregável(is)</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <span>{groupProgress.percent}% de progresso</span>
                        {dueDate ? <span>{formatDateBR(dueDate)}</span> : null}
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border/70" role="progressbar" aria-label="Progresso do grupo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={groupProgress.percent}>
                        <div className="h-full rounded-full bg-next-cyan transition-all" style={{ width: `${groupProgress.percent}%` }} />
                      </div>

                      <div className="mt-3 border-t border-border/70 pt-3">
                        <p className={`text-[11px] font-semibold ${fullyPublished ? "text-next-cyan" : "text-muted-foreground"}`}>
                          {fullyPublished
                            ? `Concluído · ${publishedCount}/${activeCount} publicados`
                            : mixedStatuses
                              ? "Em andamento · status mistos"
                              : "Em andamento"}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {statusDistribution.map((item) => (
                            <span key={item.status} className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${item.className}`}>
                              {item.count} {item.label}
                            </span>
                          ))}
                        </div>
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

      {selectedBundle ? (
        <div className="os-modal-overlay fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={closeSelectedBundle}>
          <div className="os-modal-panel max-h-[calc(100dvh-2rem)] w-full max-w-4xl overflow-y-auto rounded-2xl border border-border bg-card p-5 sm:p-6" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <PackageOpen className="h-5 w-5 text-next-pink" />
                  <h2 className="truncate text-xl font-black text-foreground">{clientDisplayName(selectedBundle.cliente, "Grupo de entregáveis")}</h2>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{compactBundleContext(selectedBundle)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{selectedBundle.pieces.length} entregável(is) neste grupo</p>
                {selectedBundleRoteirosUrl ? (
                  <a href={selectedBundleRoteirosUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 rounded-xl border border-next-pink/25 bg-next-pink/10 px-3 py-2 text-xs font-semibold text-next-pink" title="Abrir a pasta de roteiros deste ciclo no Google Drive">
                    <FolderOpen className="h-4 w-4" /> Abrir roteiros
                  </a>
                ) : null}
              </div>
              <button type="button" onClick={closeSelectedBundle} className="rounded-lg p-2 text-muted-foreground hover:bg-foreground/5 hover:text-foreground" aria-label="Fechar grupo de entregáveis">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {selectedBundleGroups.map((group) => (
                <section key={group.key} className="rounded-2xl border border-border bg-secondary/40 p-4">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                    <div>
                      <h3 className="text-base font-black text-foreground">{group.label}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">{group.progress.done}/{group.progress.total} concluído(s)</p>
                    </div>
                    <div className="min-w-36">
                      <div className="flex items-center justify-between text-[11px]"><span className="text-muted-foreground">Progresso</span><span className="font-bold text-next-cyan">{group.progress.percent}%</span></div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-border/70"><div className="h-full rounded-full bg-next-cyan" style={{ width: `${group.progress.percent}%` }} /></div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {group.pieces.map((peca) => {
                const responsible = responsibleIdentity(peca, responsibleDirectory);
                const progress = getDeliverableProgress(peca);
                const pieceStatus = boardStatusForPiece(peca);
                const finalMaterialUrl = safeExternalHref(peca.link_do_arquivo);
                const hasCaption = Boolean(String(peca.legenda_pronta || "").trim());
                const isResuming = resumeAutomaticStatus.isPending && resumeAutomaticStatus.variables === peca.id;
                return (
                  <article
                    key={peca.id}
                    onClick={() => handleEdit(peca)}
                    title="Clique no entregável para editar"
                    className="cursor-pointer rounded-xl border border-border bg-secondary p-4 transition hover:border-next-pink/25 hover:bg-secondary/80"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-foreground">{peca.nome_peca}</h3>
                        {String(peca.tema_titulo || "").trim() ? (
                          <p className="mt-1 text-xs font-semibold leading-snug text-foreground/80">{peca.tema_titulo}</p>
                        ) : null}
                        <div className="mt-1 text-[11px] text-muted-foreground"><span className="mr-1">Referência:</span><ResponsibleStatus identity={responsible} compact /></div>
                        {peca.roteiro_revisao_pendente ? (
                          <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-2 text-xs leading-relaxed text-amber-200" title={peca.roteiro_revisao_motivo || "Nova versão do roteiro precisa ser conferida"}>
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{peca.roteiro_revisao_motivo || "Revisão aprovada. Confira o roteiro antes de substituir este material."}</span>
                          </p>
                        ) : null}
                      </div>
                      <PieceStatusControl
                        status={pieceStatus}
                        canEdit={canPerform("update", "PecaConteudo")}
                        onChange={(nextStatus) => handleQuickStatus(peca, nextStatus)}
                        pieceName={peca.nome_peca}
                      />
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                      <span>{peca.tipo_de_peca || "—"}</span>
                      <span>{peca.canal || "—"}</span>
                      {peca.prazo ? <span>Prazo {formatDateBR(peca.prazo)}</span> : null}
                    </div>

                    {progress.isBatch ? (
                      <div className="mt-3 rounded-lg border border-border/70 bg-card/60 p-3">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="font-semibold text-foreground">{progress.summary}</span>
                          <span className="font-semibold text-next-cyan">{progress.percent}%</span>
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border/70">
                          <div className="h-full rounded-full bg-next-cyan" style={{ width: `${progress.percent}%` }} />
                        </div>
                      </div>
                    ) : null}

                    {(finalMaterialUrl || hasCaption) ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                        {finalMaterialUrl ? (
                          <a
                            href={finalMaterialUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-next-pink/35 bg-next-pink/10 px-2.5 text-[11px] font-bold text-next-pink transition hover:border-next-pink/55 hover:bg-next-pink/15"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> Assistir
                          </a>
                        ) : null}
                        {hasCaption ? (
                          <button type="button" onClick={() => void handleCopyCaption(peca)} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border/70 bg-secondary/55 px-3 text-[11px] font-semibold text-muted-foreground/75 transition hover:border-border hover:bg-secondary/80 hover:text-muted-foreground">
                            <Copy className="h-3 w-3" /> Copiar legenda
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {(pieceStatus === "aprovado" || peca.status_override_ativo) ? (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3" onClick={(event) => event.stopPropagation()}>
                        {pieceStatus === "aprovado" ? (
                          <button
                            type="button"
                            onClick={() => void handleQuickStatus(peca, "publicado")}
                            className="inline-flex h-8 items-center justify-center rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/15"
                          >
                            Marcar publicado
                          </button>
                        ) : null}
                        {peca.status_override_ativo ? (
                          <button
                            type="button"
                            onClick={() => resumeAutomaticStatus.mutate(peca.id)}
                            disabled={isResuming}
                            className="inline-flex h-8 items-center justify-center rounded-lg border border-border bg-card px-3 text-[11px] font-semibold text-muted-foreground transition hover:border-next-cyan/30 hover:text-next-cyan disabled:cursor-wait disabled:opacity-60"
                            title="Remove a alteração manual e volta a calcular o status pelas tarefas."
                          >
                            {isResuming ? "Retomando..." : "Retomar automático"}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <PecaModal
        open={modalOpen}
        onOpenChange={handleModalChange}
        peca={selectedPeca}
        ciclos={ciclos}
        projetos={projetos}
        clientes={clientes}
        tarefas={tarefas}
      />

    </div>
  );
}
