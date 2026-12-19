import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { queryClientInstance } from "@/lib/query-client";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, ChevronDown, Columns3, Copy, ExternalLink, FolderOpen, PackageOpen, X } from "lucide-react";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { PecaModal } from "@/features/os/pecas/PecaModal";
import { NativeProjectPieceMetadata, canOpenNativePieceMetadata } from "@/features/os/pecas/NativeProjectPieceMetadata";
import { appParams } from "@/lib/app-params";
import NativeDeliverableDetails from "@/features/os/pecas/NativeDeliverableDetails";
import { buildNativeDeliveryDetails, deliverableCycleHistoryRoute, nativeDeliveryPiece } from "@/features/os/pecas/native-deliverable-details";
import { PhotoAlbumLink } from "@/features/os/pecas/PhotoAlbumLink";
import { normalizePecaStatus, normalizePecaStatusRecord, PECA_STATUS_OPTIONS } from "@/features/os/pecas/peca.schema";
import { usePecasPageData, useResponsibleDirectory, useResumePieceAutomaticStatusMutation } from "@/hooks/next-os/useNextOS";
import { MetricGrid } from "@/components/os/MetricGrid";
import { useAuth } from "@/lib/AuthContext";
import { ResponsibleStatus } from "@/components/os/ResponsibleUserSelect";
import { EditorialCalendar } from "@/features/os/pecas/EditorialCalendar";
import { responsibleIdentity } from "@/lib/responsible-users";
import { getDeliverableGroupProgress, getDeliverableProgress, safeExternalHref } from "@/features/os/pecas/deliverableProgress";
import { formatDateBR } from "@/lib/date-format";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";
import { atualizarPeca, confirmarAprovacaoPeca, confirmarPublicacaoPeca } from "@/commands/producao/peca.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { clearCycleBundleDeepLink, cycleBundleKey, shouldAutoOpenCycleBundle } from "@/features/os/pecas/deliverablesNavigation";
import { EntregaveisToolbar } from "@/features/os/pecas/EntregaveisToolbar";
import { clientDisplayName } from "@/lib/client-display";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { currentLocalDate, selectVisiblePieces, countVisiblePieces } from "@/features/os/pecas/deliverablesFilters";
import { daysBefore } from "@/features/os/shared/operational-date-range";
import { OPERATIONAL_WINDOW_KEY } from "@/features/os/operational-window";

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
  if (bundle?.ciclo) return cyclePeriodDisplay(bundle.ciclo, bundle.contrato, "compact") || "Período contratual";
  return "Sem contexto operacional";
}

export default function OSPecas() {
  const { canPerform, empresaId, user, switchingWorkspace } = useAuth();
  const nativeMode = appParams.nativeSession === true;
  const legacyCanCreate = !nativeMode && canPerform("create", "PecaConteudo");
  const legacyCanEdit = !nativeMode && canPerform("update", "PecaConteudo");
  const canReadNative = nativeMode && !switchingWorkspace && Boolean(empresaId && user?.id) && canPerform("read", "PecaConteudo");
  const canReadHistory = canReadNative && canPerform("read", "RoteiroGeracao");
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
  const [fileStatus, setFileStatus] = useState("todos");
  const [monthFilter, setMonthFilter] = useState(OPERATIONAL_WINDOW_KEY);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedPeca, setSelectedPeca] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [nativeTarget, setNativeTarget] = useState(null);
  useEffect(() => { setNativeTarget(null); }, [empresaId, user?.id, switchingWorkspace]);
  const [metadataTarget, setMetadataTarget] = useState(null);
  const metadataPreview = appParams.nativeSession === true && import.meta.env.VITE_NEXTOS_PROJECT_PIECE_METADATA_PREVIEW === "true";
  const cycleMetadataPreview = appParams.nativeSession === true && import.meta.env.VITE_NEXTOS_CYCLE_PIECE_METADATA_PREVIEW === "true";
  const cycleMetadataEligible = (piece, cycle) => cycleMetadataPreview && cycleFilter && cycle?.id === cycleFilter &&
    piece?.ciclo_mensal_id === cycleFilter && !piece?.projeto_id && piece.arquivado === false && piece.publicado === false &&
    piece.cliente_id === cycle.cliente_id && !["concluido", "cancelado"].includes(cycle.status_do_ciclo) &&
    ["briefing", "roteiro", "producao", "revisao_interna"].includes(piece.status_da_peca);
  useEffect(() => { setMetadataTarget(null); }, [empresaId, user?.id, switchingWorkspace, cycleFilter]);
  const editingMetadata = (metadataTarget?.cycleId ? cycleMetadataPreview && metadataTarget.cycleId === cycleFilter : metadataPreview)
    && !switchingWorkspace && !!user?.id
    && metadataTarget?.empresaId === empresaId && metadataTarget?.identity === user.id ? metadataTarget : null;
  const [selectedBundleKey, setSelectedBundleKey] = useState("");
  const [viewMode, setViewMode] = useState("board");
  const statusSyncingRef = useRef(new Set());
  const boardGestureRef = useRef(null);
  const queryClient = queryClientInstance;
  const resumeAutomaticStatus = useResumePieceAutomaticStatusMutation();

  const {
    pecas, ciclos, projetos, clientes, tarefas, isLoading, isFetching, error, refetchAll, partialErrors, usingCachedPecas,
    getClienteById, getCicloById, getContratoById, getProjetoById,
  } = usePecasPageData();

  const selectedNativePiece = !error && canReadNative && nativeTarget?.empresaId === empresaId
    && nativeTarget.identity === user?.id ? nativeDeliveryPiece(pecas, {
      empresaId, id: nativeTarget.id, cycleId: cycleFilter, projectId: projectFilter,
    }) : null;
  const nativeCycle = selectedNativePiece ? getCicloById(selectedNativePiece.ciclo_mensal_id) : null;
  const nativeProject = selectedNativePiece ? getProjetoById(selectedNativePiece.projeto_id) : null;
  const nativeDetails = selectedNativePiece ? buildNativeDeliveryDetails({
    piece: selectedNativePiece,
    empresaId,
    cycle: nativeCycle,
    project: nativeProject,
    client: getClienteById(selectedNativePiece.cliente_id || nativeCycle?.cliente_id || nativeProject?.cliente_id),
    responsibleName: responsibleIdentity(selectedNativePiece, responsibleDirectory).name,
  }) : null;

  const today = currentLocalDate();

  const activeClientes = useMemo(() => {
    const ids = new Set(pecas.map((p) => p.cliente_id || getCicloById(p.ciclo_mensal_id)?.cliente_id || getProjetoById(p.projeto_id)?.cliente_id).filter(Boolean));
    return clientes.filter((c) => ids.has(c.id));
  }, [pecas, clientes, getCicloById, getProjetoById]);

  const activeResponsaveis = useMemo(() => [...new Map(pecas.map((piece) => {
    const identity = responsibleIdentity(piece, responsibleDirectory);
    return [pieceResponsibleKey(piece), { value: pieceResponsibleKey(piece), label: identity.name }];
  }).filter(([value]) => value)).values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")), [pecas, responsibleDirectory]);

  // Links diretos sempre mostram o ciclo/projeto solicitado, mesmo de meses antigos.
  const requestedMonth = searchParams.get("mes") || "";
  const activeMonth = cycleFilter || projectFilter ? "todos"
    : (["7d", "15d", OPERATIONAL_WINDOW_KEY, "custom", "todos", "sem_ciclo"].includes(requestedMonth)
      || /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth))
      ? requestedMonth : monthFilter;
  const filteredPecas = useMemo(() => selectVisiblePieces(pecas, {
    month: activeMonth, status: statusFilter, fileStatus, cycleId: cycleFilter, projectId: projectFilter,
    clientId: clienteFilter, ownerId: responsavelFilter, search, dateFrom, dateTo, today,
    getCycle: getCicloById, getProject: getProjetoById, responsibleKey: pieceResponsibleKey,
  }), [pecas, activeMonth, search, clienteFilter, responsavelFilter, statusFilter, fileStatus, cycleFilter, projectFilter, dateFrom, dateTo, today, getCicloById, getProjetoById]);
  const visibleStats = useMemo(() => countVisiblePieces(filteredPecas), [filteredPecas]);

  const bundles = useMemo(() => {
    const map = new Map();
    for (const peca of filteredPecas) {
      const ciclo = getCicloById(peca.ciclo_mensal_id);
      const projeto = getProjetoById(peca.projeto_id);
      const contrato = getContratoById(ciclo?.contrato_id);
      const cliente = getClienteById(peca.cliente_id || ciclo?.cliente_id || projeto?.cliente_id);
      const key = ciclo?.id ? `cycle:${ciclo.id}` : projeto?.id ? `project:${projeto.id}` : `other:${cliente?.id || peca.cliente_id || "sem-contexto"}`;
      if (!map.has(key)) {
        map.set(key, { key, ciclo, contrato, projeto, cliente, pieces: [] });
      }
      map.get(key).pieces.push(peca);
    }
    return [...map.values()].map((bundle) => ({
      ...bundle,
      pieces: bundle.pieces.sort((a, b) => Number(a.ordem_da_peca || 0) - Number(b.ordem_da_peca || 0)),
      status: bundleBoardStatus(bundle.pieces),
    }));
  }, [filteredPecas, getCicloById, getContratoById, getProjetoById, getClienteById]);

  const grouped = useMemo(() => {
    const map = Object.fromEntries(COLUMNS.map((col) => [col.key, []]));
    for (const bundle of bundles) {
      const key = COLUMNS.some((col) => col.key === bundle.status) ? bundle.status : "producao";
      map[key].push(bundle);
    }
    return map;
  }, [bundles]);

  const visibleColumns = useMemo(() => COLUMNS.filter((column) => {
    if (statusFilter === "cancelado") return column.key === "cancelado";
    if (statusFilter === "publicado") return column.key === "publicado";
    if (statusFilter === "andamento") return !["cancelado", "publicado"].includes(column.key);
    if (statusFilter === "aguardando") return column.key === "aguardando_aprovacao";
    if (statusFilter === "aprovado") return column.key === "aprovado";
    return column.key !== "cancelado";
  }), [statusFilter]);

  const selectedBundle = useMemo(() => bundles.find((bundle) => bundle.key === selectedBundleKey) || null, [bundles, selectedBundleKey]);
  const selectedBundleRoteirosUrl = nativeMode ? "" : driveFolderHref(selectedBundle?.ciclo?.driveRoteirosFolderId);

  useEffect(() => {
    if (!autoOpenCycleBundle || !cycleFilter) return;
    const key = cycleBundleKey(cycleFilter);
    if (!key || selectedBundleKey === key || !bundles.some((bundle) => bundle.key === key)) return;
    setViewMode("board");
    setSelectedBundleKey(key);
  }, [autoOpenCycleBundle, bundles, cycleFilter, selectedBundleKey]);

  useEffect(() => {
    if (!pieceDeepLink || !pecas.length) return;
    if (nativeMode) {
      if (!canReadNative || error) return;
      const piece = nativeDeliveryPiece(pecas, { empresaId, id: pieceDeepLink, cycleId: cycleFilter, projectId: projectFilter });
      if (!piece) return;
      setViewMode("board");
      if (piece.ciclo_mensal_id) setSelectedBundleKey(cycleBundleKey(piece.ciclo_mensal_id));
      setNativeTarget((prior) => prior?.id === piece.id && prior.empresaId === empresaId && prior.identity === user?.id
        ? prior : { id: piece.id, empresaId, identity: user?.id });
      return;
    }
    const piece = pecas.find((item) => String(item.id) === String(pieceDeepLink));
    if (!piece) return;
    setViewMode("board");
    if (piece.ciclo_mensal_id) setSelectedBundleKey(cycleBundleKey(piece.ciclo_mensal_id));
    setSelectedPeca(piece);
    setModalOpen(true);
  }, [pieceDeepLink, pecas, nativeMode, canReadNative, error, cycleFilter, projectFilter, empresaId, user?.id]);

  const handleBoardPointerDown = (event) => {
    boardGestureRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      scrolled: false,
    };
  };

  const handleBoardPointerMove = (event) => {
    const gesture = boardGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 10) {
      gesture.scrolled = true;
    }
  };

  const handleBoardPointerCancel = (event) => {
    if (boardGestureRef.current?.pointerId === event.pointerId) {
      boardGestureRef.current.scrolled = true;
    }
  };

  const openSelectedBundle = (key, event) => {
    // Um gesto de rolagem pode gerar pointerup e ate click sintetico no Safari/iOS.
    // Somente um toque sem arraste (ou click de teclado) deve abrir o grupo.
    const scrolled = boardGestureRef.current?.scrolled;
    boardGestureRef.current = null;
    if (scrolled && event?.detail !== 0) {
      event.preventDefault();
      return;
    }
    if (key) setSelectedBundleKey(key);
  };

  const closeSelectedBundle = () => {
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
  const handleEdit = (peca) => {
    if (nativeMode) {
      if (canReadNative && !error && nativeDeliveryPiece(pecas, { empresaId, id: peca.id, cycleId: cycleFilter, projectId: projectFilter })) {
        setNativeTarget({ id: peca.id, empresaId, identity: user?.id });
      }
      return;
    }
    setSelectedPeca(peca);
    setModalOpen(true);
  };
  const closeNativeDetails = () => {
    setNativeTarget(null);
    if (pieceDeepLink) {
      const next = new URLSearchParams(searchParams);
      next.delete("peca");
      setSearchParams(next, { replace: true });
    }
  };
  const handleRescheduleBatch = async (pieces, newDate, oldDate) => {
    const queryKey = nextOsKeys.pecas();
    const previous = queryClient.getQueryData(queryKey);
    const ids = new Set(pieces.map((piece) => piece.id));

    queryClient.setQueryData(queryKey, (/** @type {any[]} */ current = []) => current.map((item) => (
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

    queryClient.setQueryData(queryKey, (/** @type {any[]} */ current = []) => current.map((item) => (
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
      queryClient.setQueryData(queryKey, (/** @type {any[]} */ current = []) => current.map((item) => (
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
    <div className="os-page os-deliverables-page">
      <EntregaveisToolbar
        search={search}
        onSearchChange={setSearch}
        month={activeMonth}
        onMonthChange={(value) => {
          setMonthFilter(value);
          if (value === "custom" && (!dateFrom || !dateTo)) {
            setDateFrom(daysBefore(today, 29));
            setDateTo(today);
          }
          const next = new URLSearchParams(searchParams);
          next.delete("mes");
          setSearchParams(next, { replace: true });
        }}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        monthLocked={Boolean(cycleFilter || projectFilter)}
        onRefresh={() => void refetchAll()}
        isFetching={isFetching}
        canCreate={legacyCanCreate}
        onCreate={handleCreate}
        activeFilters={(clienteFilter !== "todos" ? 1 : 0) + (responsavelFilter !== "todos" ? 1 : 0) + (statusFilter !== "ativos" ? 1 : 0) + (fileStatus !== "todos" ? 1 : 0) + (cycleFilter ? 1 : 0) + (projectFilter ? 1 : 0) + (activeMonth !== OPERATIONAL_WINDOW_KEY && !cycleFilter && !projectFilter ? 1 : 0)}
        onClearFilters={() => {
          setClienteFilter("todos");
          setResponsavelFilter("todos");
          setStatusFilter("ativos");
          setFileStatus("todos");
          setMonthFilter(OPERATIONAL_WINDOW_KEY);
          setDateFrom("");
          setDateTo("");
          const next = new URLSearchParams(searchParams);
          next.delete("ciclo");
          next.delete("projeto");
          next.delete("mes");
          setSearchParams(next, { replace: true });
        }}
      >
          <div className="grid grid-cols-2 gap-2">
            <select aria-label="Status do entregável" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
              <option value="ativos">Todos, exceto cancelados</option>
              <option value="andamento">Andamento</option>
              <option value="aguardando">Aguardando</option>
              <option value="aprovado">Aprovados</option>
              <option value="publicado">Publicados</option>
              <option value="cancelado">Cancelados</option>
            </select>
            <select value={clienteFilter} onChange={(e) => setClienteFilter(e.target.value)} className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
              <option value="todos">Clientes</option>
              {activeClientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
            <select value={responsavelFilter} onChange={(e) => setResponsavelFilter(e.target.value)} className="col-span-2 w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
              <option value="todos">Equipe</option>
              <option value="">Sem dono</option>
              {activeResponsaveis.map((owner) => <option key={owner.value} value={owner.value}>{owner.label}</option>)}
            </select>
            <select aria-label="Arquivo final" value={fileStatus} onChange={(e) => setFileStatus(e.target.value)} className="col-span-2 w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
              <option value="todos">Arquivo final: todos</option>
              <option value="vinculado">{nativeMode ? "Com referência registrada" : "Com link de arquivo final"}</option>
              <option value="sem_vinculo">{nativeMode ? "Sem referência registrada" : "Sem link de arquivo final"}</option>
            </select>
          </div>
          {cycleFilter || projectFilter ? <p className="mt-2 text-xs font-semibold text-next-cyan">{cycleFilter ? "Ciclo selecionado" : "Projeto selecionado"} — histórico preservado</p> : null}
      </EntregaveisToolbar>

      {nativeMode ? <p className="mb-3 text-xs text-muted-foreground">Os entregáveis podem ser consultados. Alterações de status, agendamento e descoberta de arquivos ainda não estão disponíveis no Next OS nativo.</p> : null}
      <MetricGrid className="sm:grid-cols-4" items={[
          { label: "Total", value: visibleStats.total },
          { label: "Produção", value: visibleStats.producao },
          { label: "Aguardando", value: visibleStats.aprovacao },
          { label: "Publicados", value: visibleStats.publicadas },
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
          onRescheduleBatch={legacyCanEdit ? handleRescheduleBatch : undefined}
          canCreate={legacyCanCreate}
        />
      ) : filteredPecas.length === 0 ? <EmptyBlock message="Nenhum entregável neste filtro." /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4"
          onPointerDownCapture={handleBoardPointerDown}
          onPointerMoveCapture={handleBoardPointerMove}
          onPointerCancelCapture={handleBoardPointerCancel}
        >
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
                      onClick={(event) => openSelectedBundle(bundle.key, event)}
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
                {canReadHistory && selectedBundle.ciclo && deliverableCycleHistoryRoute(selectedBundle.ciclo.id) ? (
                  <Link to={deliverableCycleHistoryRoute(selectedBundle.ciclo.id)} className="mt-3 inline-flex rounded-lg border border-next-pink/25 bg-next-pink/10 px-3 py-2 text-xs font-semibold text-next-pink">Histórico de roteiros do grupo</Link>
                ) : null}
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
                const finalMaterialUrl = nativeMode ? "" : safeExternalHref(peca.link_do_arquivo);
                const isPhoto = peca.tipo_de_peca === "foto";
                const canDiscoverAlbum = isPhoto && pieceStatus !== "cancelado" && legacyCanEdit;
                const hasCaption = Boolean(String(peca.legenda_pronta || "").trim());
                const isResuming = resumeAutomaticStatus.isPending && resumeAutomaticStatus.variables === peca.id;
                return (
                  <article
                    key={peca.id}
                    onClick={nativeMode ? undefined : () => handleEdit(peca)}
                    title={nativeMode ? undefined : "Clique no entregável para editar"}
                    className={`rounded-xl border border-border bg-secondary p-4 transition hover:border-next-pink/25 hover:bg-secondary/80 ${nativeMode ? "" : "cursor-pointer"}`}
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
                        canEdit={legacyCanEdit}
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

                    {canReadNative ? <button type="button" aria-haspopup="dialog" aria-label={`Ver detalhes de ${peca.nome_peca || "entregável"}`} onClick={() => handleEdit(peca)}
                      className="mt-3 mr-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground">
                      Ver detalhes
                    </button> : null}
                    {!switchingWorkspace && user?.id && empresaId && canPerform("update", "PecaConteudo") && ((metadataPreview && canOpenNativePieceMetadata(peca)) || cycleMetadataEligible(peca, selectedBundle.ciclo)) ? (
                      <button type="button" onClick={(event) => { event.stopPropagation(); setMetadataTarget({ empresaId, identity: user.id, id: peca.id, cycleId: peca.ciclo_mensal_id || undefined }); }}
                        className="mt-3 inline-flex rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground">
                        Editar tema e legenda
                      </button>
                    ) : null}

                    {(finalMaterialUrl || hasCaption || canDiscoverAlbum) ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                        {isPhoto ? (
                          <PhotoAlbumLink pieceId={peca.id} linkedUrl={finalMaterialUrl} empresaId={empresaId} canDiscover={canDiscoverAlbum}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-next-pink/35 bg-next-pink/10 px-2.5 text-[11px] font-bold text-next-pink transition hover:border-next-pink/55 hover:bg-next-pink/15 disabled:opacity-50"
                            onLinked={(url, result) => {
                              const count = result?.completedCount;
                              const patch = { link_do_arquivo: url, ...(Number.isInteger(count) ? { quantidade_concluida: count } : {}) };
                              if (url === peca.link_do_arquivo && (!Number.isInteger(count) || Number(peca.quantidade_concluida || 0) === count) && !result?.updated) return;
                              queryClient.setQueryData(nextOsKeys.pecas(), (current) => Array.isArray(current) ? current.map((item) => item.id === peca.id ? { ...item, ...patch } : item) : current);
                              void queryClient.invalidateQueries({ queryKey: nextOsKeys.pecas() });
                            }} />
                        ) : finalMaterialUrl ? (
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

                    {(!nativeMode && (pieceStatus === "aprovado" || peca.status_override_ativo)) ? (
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

      {editingMetadata ? (
        <NativeProjectPieceMetadata
          key={JSON.stringify([editingMetadata.empresaId, editingMetadata.identity, editingMetadata.id, editingMetadata.cycleId])}
          empresaId={editingMetadata.empresaId}
          pieceId={editingMetadata.id}
          cycleId={editingMetadata.cycleId}
          onClose={() => setMetadataTarget(null)}
          onSaved={() => {
            setMetadataTarget(null);
            void refetchAll().catch(() => undefined);
            toast.success("Tema e legenda salvos.");
          }}
        />
      ) : null}
      {nativeMode ? (
        <NativeDeliverableDetails details={nativeDetails} onClose={closeNativeDetails} canReadHistory={canReadHistory} />
      ) : <PecaModal
        open={modalOpen}
        onOpenChange={handleModalChange}
        peca={selectedPeca}
        ciclos={ciclos}
        projetos={projetos}
        clientes={clientes}
        tarefas={tarefas}
      />}

    </div>
  );
}
