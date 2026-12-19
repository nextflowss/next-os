// @ts-nocheck
import { ListToolbar } from "@/components/os/ListToolbar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { toast } from "sonner";
import { readOperationalResource, operationalKey, OPERATIONAL_STALE_MS } from "@/services/access/operational-reads";
import { recordPerformanceMetric } from "@/services/diagnostics/performance-metrics.service";
import { useAuth } from "@/lib/AuthContext";
import { appParams } from "@/lib/app-params";
import { NativeCycleProgressPreview, canOpenNativeCyclePreview } from "@/features/os/ciclos/NativeCycleProgressPreview";
import { atualizarCiclo } from "@/commands/ciclos/ciclo.commands";
import { SearchableSelect } from "@/components/shared/SearchableSelect";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { createCycleFlowFromContract, getCurrentMonthRef, getLastDayOfMonth } from "@/lib/nextos";
import { contractCyclePeriodForDate, contractCyclePeriodForMonth, contractCyclePeriodForCycle, cycleNameForPeriod, cyclePeriodDisplay, cycleIntersectsCalendarMonth, formatCyclePeriodCompact, validateOperationalCycleDates } from "@/services/contratos/contract-cycle-period";
import { unwrapCommandResult } from "@/services/core/command-result";
import { Archive, AlertTriangle, CheckSquare, Copy, FileText, Layers, MessageCircle, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { GerarTarefasCicloDialog } from "@/features/os/ciclos/GerarTarefasCicloDialog";
import { CycleLifecycleDialog } from "@/features/os/ciclos/CycleLifecycleDialog";
import { MetricGrid } from "@/components/os/MetricGrid";
import LoadingIssueNotice from "@/components/os/LoadingIssueNotice";
import { driveService } from "@/services/drive/drive.service";
import { cycleCascadeInvalidationKeys } from "@/services/ciclos/cycle-cascade.cache";
import { useResponsibleDirectory } from "@/hooks/next-os/useNextOS";
import { buildCycleOperationalSummary, formatCycleOperationalIssues } from "@/services/producao/production-state";
import { CycleResponsibilityFields } from "@/components/os/CycleResponsibilityFields";
import { ResponsibleStatus } from "@/components/os/ResponsibleUserSelect";
import { responsibleIdentity, responsibleNamesForRecord } from "@/lib/responsible-users";
import { formatDateBR } from "@/lib/date-format";
import { cycleDeliverablesHref } from "@/features/os/pecas/deliverablesNavigation";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { CompactActionsMenu } from "@/components/os/CompactActionsMenu";
import { FilterDisclosure } from "@/components/os/FilterDisclosure";
import { clientDisplayName } from "@/lib/client-display";
import { publicUrl } from "@/lib/public-origin";
import { copyDeferredTextFromGesture, copyTextToClipboard } from "@/lib/clipboard";
import { PortalShareDialog } from "@/features/os/ciclos/PortalShareDialog";
import { portalShareErrorMessage } from "@/features/os/ciclos/portalShareNavigation";
import { subscribeOperationalChanges, upsertConfirmedRecords } from "@/services/access/operational-cache";

const SAUDE_COLORS = {
  saudavel: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  bloqueado: "bg-orange-500/10 text-orange-400 border-orange-500/20",
  atrasado: "bg-red-500/10 text-red-400 border-red-500/20",
  concluido: "bg-green-500/10 text-green-400 border-green-500/20",
  otimo: "bg-green-500/10 text-green-400 border-green-500/20",
  bom: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  atencao: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  critico: "bg-red-500/10 text-red-400 border-red-500/20",
};

const STATUS_COLORS = {
  planejamento: "bg-muted text-muted-foreground border-border",
  em_andamento: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  concluido: "bg-green-500/10 text-green-400 border-green-500/20",
  cancelado: "bg-red-500/10 text-red-400 border-red-500/20",
};

const STATUS_LABELS = {
  planejamento: "Planejamento",
  em_andamento: "Em andamento",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

function cycleWorkflowStatus(status) {
  if (["revisao", "aprovacao", "atrasado"].includes(status)) return "em_andamento";
  return STATUS_LABELS[status] ? status : "planejamento";
}

const SAUDE_LABELS = {
  saudavel: "Saudável",
  bloqueado: "Bloqueado",
  atrasado: "Atrasado",
  concluido: "Concluído",
  otimo: "Ótimo",
  bom: "Bom",
  atencao: "Atenção",
  critico: "Crítico",
};

function cycleCardTitle(ciclo, cliente) {
  return clientDisplayName(cliente, String(ciclo?.nome_ciclo || "Ciclo").trim() || "Ciclo");
}

function normalizeWhatsAppNumber(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export default function OSCiclos() {
  const { canPerform, papel, empresaId, accessProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const focusedCycleId = searchParams.get("ciclo") || "";
  const clearCycleFocus = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("ciclo");
    setSearchParams(next);
  };
  const responsibleDirectory = useResponsibleDirectory("CicloMensal").data || [];
  const queryClient = useQueryClient();
  const cached = (resource, options) => queryClient.getQueryData(operationalKey(resource, options));
  const [ciclos, setCiclos] = useState(() => cached("CicloMensal", { includeArchived: true }) || []);
  const [clientes, setClientes] = useState(() => cached("Cliente") || []);
  const [contratos, setContratos] = useState(() => cached("Contrato") || []);
  const [catalogo, setCatalogo] = useState(() => (cached("Catalogo") || []).filter((item) => item.tipo_item !== "produto"));
  const [tarefas, setTarefas] = useState(() => cached("Tarefa") || []);
  const [pecas, setPecas] = useState(() => cached("PecaConteudo") || []);
  const [conversasRoteiro, setConversasRoteiro] = useState(
    () => (cached("ConversaIA") || []).filter((item) => item.tipo === "roteiro" && item.status !== "excluida"));
  const [roteiroGeracoes, setRoteiroGeracoes] = useState(() => cached("RoteiroGeracao") || []);
  const [loading, setLoading] = useState(() => !Array.isArray(cached("CicloMensal", { includeArchived: true })));
  const [hasLoadedCycles, setHasLoadedCycles] = useState(() => Array.isArray(cached("CicloMensal", { includeArchived: true })));
  const hasLoadedCyclesRef = useRef(Array.isArray(cached("CicloMensal", { includeArchived: true })));
  const [loadError, setLoadError] = useState("");
  const [partialLoadErrors, setPartialLoadErrors] = useState([]);
  const loadVersionRef = useRef(0);
  const loadInFlightRef = useRef(null);
  const recoveryTimerRef = useRef(null);
  const recoveryAttemptRef = useRef(0);
  const productionRefreshTimerRef = useRef(null);
  const [modal, setModal] = useState(null);
  const [progressPreviewTarget, setProgressPreviewTarget] = useState(null);
  const previewEnabled = appParams.nativeSession === true && import.meta.env.VITE_NEXTOS_CYCLE_PROGRESS_PREVIEW === "true";
  const canPreview = (cycle) => previewEnabled && canOpenNativeCyclePreview({ cycle, empresaId, profile: accessProfile, canPerform });
  useEffect(() => { setProgressPreviewTarget(null); }, [empresaId, focusedCycleId]);
  const [driveSyncingId, setDriveSyncingId] = useState("");
  const [sharingId, setSharingId] = useState("");
  const [copyingId, setCopyingId] = useState("");
  const [manualCopyUrl, setManualCopyUrl] = useState("");
  const [pendingPinShare, setPendingPinShare] = useState(null);
  const [tarefasDialog, setTarefasDialog] = useState(null);
  const [lifecycleDialog, setLifecycleDialog] = useState(null);
  const [cycleView, setCycleView] = useState("active");
  const [search, setSearch] = useState("");
  const [clienteFilter, setClienteFilter] = useState("todos");
  const [monthFilter, setMonthFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [saudeFilter, setSaudeFilter] = useState("todos");
  const [responsavelFilter, setResponsavelFilter] = useState("todos");
  const load = () => {
    // Safari pode disparar reconexão, visibilitychange e cliques quase juntos.
    // Reutilizar a leitura em curso evita rajadas e respostas fora de ordem.
    if (loadInFlightRef.current) return loadInFlightRef.current;
    const started = performance.now();
    const version = ++loadVersionRef.current;
    if (!hasLoadedCyclesRef.current) setLoading(true);
    const request = (async () => {
      try {
        // Ciclos tem prioridade: nao concorrer com sete leituras auxiliares na
        // primeira abertura. Uma falha no detalhe nao esconde a lista principal.
        const confirmedCycles = await readOperationalResource(queryClient, "CicloMensal", { includeArchived: true });
        if (version !== loadVersionRef.current) return;
        if (!Array.isArray(confirmedCycles)) throw new Error("Não foi possível consultar os ciclos.");
        recordPerformanceMetric({ kind: "screen", operation: "ciclos.primeiros_dados", elapsedMs: performance.now() - started });
        setCiclos(confirmedCycles);
        hasLoadedCyclesRef.current = true;
        setHasLoadedCycles(true);
        setLoadError("");
        setPartialLoadErrors([]);
        recoveryAttemptRef.current = 0;
        if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = null;

        const resources = ["Cliente", "Catalogo", "Contrato", "Tarefa", "PecaConteudo", "RoteiroGeracao"];
        const results = await Promise.allSettled([
          ...resources.map((resource) => readOperationalResource(queryClient, resource)),
          // O runtime nativo pode rejeitar todo o lote antes de aplicar allow_partial
          // quando uma entidade de IA ainda não tem adaptador. Separar só essa
          // consulta mantém sua falha visível sem afetar as leituras confirmadas.
          canPerform("read", "ConversaIA")
            ? readOperationalResource(queryClient, "ConversaIA", { isolated: appParams.nativeSession === true })
            : Promise.resolve([]),
        ]);
        if (version !== loadVersionRef.current) return;
        const data = {};
        const errors = {};
        resources.forEach((resource, index) => {
          if (results[index].status === "fulfilled") data[resource] = results[index].value;
          else errors[resource] = results[index].reason;
        });
        const conversationRead = results[resources.length];
        const conversaResult = conversationRead.status === "fulfilled"
          ? { records: conversationRead.value } : { error: conversationRead.reason };
        const updateOptional = (resource, setter) => {
          if (Array.isArray(data[resource])) setter(data[resource]);
          else if ([401, 403].includes(Number(errors[resource]?.status))) setter([]);
        };
        updateOptional("Cliente", setClientes);
        updateOptional("Contrato", setContratos);
        if (Array.isArray(data.Catalogo)) setCatalogo(data.Catalogo.filter((item) => item.tipo_item !== "produto"));
        else if ([401, 403].includes(Number(errors.Catalogo?.status))) setCatalogo([]);
        updateOptional("Tarefa", setTarefas);
        updateOptional("PecaConteudo", setPecas);
        updateOptional("RoteiroGeracao", setRoteiroGeracoes);
        if (Array.isArray(conversaResult.records)) {
          setConversasRoteiro(conversaResult.records.filter((item) => item.tipo === "roteiro" && item.status !== "excluida"));
        } else if ([401, 403].includes(Number(conversaResult.error?.status))) {
          setConversasRoteiro([]);
        }
        const labels = {
          Cliente: "Clientes", Catalogo: "Catálogo", Contrato: "Contratos",
          Tarefa: "Tarefas", PecaConteudo: "Entregas", RoteiroGeracao: "Histórico de roteiros",
        };
        setPartialLoadErrors([
          ...Object.keys(labels).filter((resource) => errors[resource]).map((resource) => labels[resource]),
          ...(conversaResult.error ? ["Conversas IA"] : []),
        ]);
        recordPerformanceMetric({ kind: "screen", operation: "ciclos.referencias", elapsedMs: performance.now() - started,
          failed: Object.keys(errors).length > 0 || Boolean(conversaResult.error) });
        setLoadError("");
      } catch (error) {
        if (version === loadVersionRef.current) {
          if ([401, 403].includes(Number(error?.status))) {
            // Revogação ou troca de acesso nunca mantém registros de um escopo
            // anterior em tela, mesmo que aquela leitura fosse confirmada.
            setCiclos([]);
            setClientes([]);
            setContratos([]);
            setCatalogo([]);
            setTarefas([]);
            setPecas([]);
            setRoteiroGeracoes([]);
            setConversasRoteiro([]);
            hasLoadedCyclesRef.current = false;
            setHasLoadedCycles(false);
          }
          setLoadError(error?.message || "Não foi possível consultar os ciclos.");
          recordPerformanceMetric({ kind: "screen", operation: "ciclos.primeiros_dados", elapsedMs: performance.now() - started,
            status: Number(error?.status || 0), failed: true });
          // O gateway ja esgotou suas tentativas. Recuperar a leitura principal
          // com backoff sem disparar novos lotes a cada renderizacao.
          const status = Number(error?.status ?? error?.response?.status ?? 0);
          if (status === 0 || status === 408 || status === 429 || status >= 500) {
            recoveryAttemptRef.current += 1;
            const delay = Math.min(5_000 * (2 ** Math.min(recoveryAttemptRef.current - 1, 3)), 40_000);
            if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
            recoveryTimerRef.current = setTimeout(() => {
              recoveryTimerRef.current = null;
              if (document.visibilityState !== "hidden" && navigator.onLine !== false) void load();
            }, delay);
          }
        }
      } finally {
        if (version === loadVersionRef.current) setLoading(false);
      }
    })();
    const tracked = request.finally(() => {
      if (loadInFlightRef.current === tracked) loadInFlightRef.current = null;
    });
    loadInFlightRef.current = tracked;
    return tracked;
  };

  useEffect(() => {
    void load();
    let refreshedAt = Date.now();
    const refreshOnResume = () => {
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      if (Date.now() - refreshedAt < 10_000) return;
      refreshedAt = Date.now();
      const state = queryClient.getQueryState(nextOsKeys.ciclosAll());
      if (!state?.dataUpdatedAt || state.isInvalidated ||
          Date.now() - state.dataUpdatedAt >= OPERATIONAL_STALE_MS) void load();
    };
    document.addEventListener("visibilitychange", refreshOnResume);
    window.addEventListener("online", refreshOnResume);
    return () => {
      document.removeEventListener("visibilitychange", refreshOnResume);
      window.removeEventListener("online", refreshOnResume);
      if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
      loadVersionRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const applyConfirmed = (resource, records) => {
      if (!Array.isArray(records) || !records.length) return;
      if (resource === "Tarefa") setTarefas((current) => upsertConfirmedRecords(current, records));
      else if (resource === "CicloMensal") setCiclos((current) => upsertConfirmedRecords(current, records, true));
      else if (resource === "PecaConteudo") setPecas((current) => upsertConfirmedRecords(current, records));
      else if (resource === "Cliente") setClientes((current) => upsertConfirmedRecords(current, records));
      else if (resource === "Contrato") setContratos((current) => upsertConfirmedRecords(current, records));
      else if (resource === "RoteiroGeracao") setRoteiroGeracoes((current) => upsertConfirmedRecords(current, records));
    };

    const unsubscribe = subscribeOperationalChanges((event) => {
      if (event.kind === "confirmed" && event.record?.id) {
        applyConfirmed(event.resource, [event.record]);
        return;
      }
      if (event.kind === "batch_confirmed") {
        applyConfirmed(event.resource, event.records);
        return;
      }
      if (event.kind !== "production_sync" || document.visibilityState === "hidden" || navigator.onLine === false) return;

      if (productionRefreshTimerRef.current) clearTimeout(productionRefreshTimerRef.current);
      productionRefreshTimerRef.current = setTimeout(() => {
        productionRefreshTimerRef.current = null;
        // Um recálculo pode alterar progresso/saúde do ciclo sem devolver todos
        // os registros na resposta original. Confirmar só as três coleções que
        // compõem o card, agrupando vários eventos consecutivos em um lote.
        void Promise.allSettled([
          readOperationalResource(queryClient, "CicloMensal", { force: true, includeArchived: true }),
          readOperationalResource(queryClient, "Tarefa", { force: true }),
          readOperationalResource(queryClient, "PecaConteudo", { force: true }),
        ]).then(([cycleResult, taskResult, pieceResult]) => {
          if (cycleResult.status === "fulfilled" && Array.isArray(cycleResult.value)) setCiclos(cycleResult.value);
          if (taskResult.status === "fulfilled" && Array.isArray(taskResult.value)) setTarefas(taskResult.value);
          if (pieceResult.status === "fulfilled" && Array.isArray(pieceResult.value)) setPecas(pieceResult.value);
        });
      }, 600);
    });

    return () => {
      unsubscribe();
      if (productionRefreshTimerRef.current) clearTimeout(productionRefreshTimerRef.current);
      productionRefreshTimerRef.current = null;
    };
  }, [queryClient]);

  const getCliente = (id) => clientes.find((item) => item.id === id);
  const getContrato = (id) => contratos.find((item) => item.id === id);
  const getProduto = (id) => catalogo.find((item) => item.id === id);
  const activeCycles = useMemo(() => ciclos.filter((item) => item.arquivado !== true), [ciclos]);
  const roteiroSummaryByCycle = useMemo(() => {
    const summaries = new Map();
    for (const cycle of ciclos) {
      const conversations = conversasRoteiro
        .filter((item) => item.ciclo_mensal_id === cycle.id && item.possui_roteiros === true)
        .sort((a, b) => String(b.data_ultima_interacao || b.updated_date || "").localeCompare(String(a.data_ultima_interacao || a.updated_date || "")));
      const generations = roteiroGeracoes
        .filter((item) => item.ciclo_mensal_id === cycle.id)
        .sort((a, b) => String(b.gerado_em || b.created_date || "").localeCompare(String(a.gerado_em || a.created_date || "")));
      const historyCount = generations.reduce((total, item) => total + Math.max(0, Number(item.quantidade_roteiros || 0)), 0);
      const legacyCount = historyCount > 0 ? 0 : conversations.reduce((total, item) => {
        const quantity = Number(item.quantidade_roteiros || 0);
        return total + (quantity > 0 ? quantity : 1);
      }, 0);
      const count = historyCount || legacyCount;
      const hasPieceScript = pecas.some((piece) => piece.ciclo_mensal_id === cycle.id && (
        piece.status_roteiro === "gerado" || piece.roteiro_conversa_id || piece.roteiros_ia
      ));
      summaries.set(cycle.id, {
        count,
        label: count > 0 ? `${count} ${count === 1 ? "roteiro" : "roteiros"}` : hasPieceScript ? "Gerado" : "Não gerado",
        conversaId: conversations[0]?.id || "",
      });
    }
    return summaries;
  }, [ciclos, conversasRoteiro, roteiroGeracoes, pecas]);
  const getSummary = useCallback((cycle) => buildCycleOperationalSummary(cycle, tarefas, pecas), [tarefas, pecas]);
  const stats = useMemo(() => ({
    ativos: activeCycles.filter((item) => item.status_do_ciclo !== "concluido").length,
    risco: activeCycles.filter((item) => ["atencao", "atrasado", "bloqueado"].includes(getSummary(item).health)).length,
    atrasados: activeCycles.filter((item) => getSummary(item).health === "atrasado").length,
    concluidos: activeCycles.filter((item) => item.status_do_ciclo === "concluido").length,
  }), [activeCycles, getSummary]);

  const filtered = useMemo(() => ciclos.filter((c) => {
    if (focusedCycleId) return String(c.id) === focusedCycleId;
    const matchArchive = cycleView === "archived"
      ? c.arquivado === true
      : cycleView === "completed"
        ? c.arquivado !== true && c.status_do_ciclo === "concluido"
        : c.arquivado !== true && c.status_do_ciclo !== "concluido";
    const cliente = getCliente(c.cliente_id);
    const responsibleIds = Array.isArray(c.responsaveis_ids) && c.responsaveis_ids.length ? c.responsaveis_ids : [c.responsavel_id].filter(Boolean);
    const responsibleNames = responsibleNamesForRecord(c, responsibleDirectory);
    const searchTerm = search.toLowerCase();
    const matchSearch = !search || c.nome_ciclo?.toLowerCase().includes(searchTerm) || clientDisplayName(cliente, "").toLowerCase().includes(searchTerm) || responsibleNames.some((name) => String(name).toLowerCase().includes(searchTerm));
    const matchCliente = clienteFilter === "todos" || c.cliente_id === clienteFilter;
    const matchStatus = statusFilter === "todos" || cycleWorkflowStatus(c.status_do_ciclo) === statusFilter;
    const matchSaude = saudeFilter === "todos" || getSummary(c).health === saudeFilter;
    const matchResponsible = responsavelFilter === "todos" || responsibleIds.includes(responsavelFilter);
    const matchMonth = !monthFilter || cycleIntersectsCalendarMonth(
      c, contratos.find((item) => item.id === c.contrato_id), monthFilter,
    );
    return matchArchive && matchSearch && matchCliente && matchStatus && matchSaude && matchResponsible && matchMonth;
  }), [ciclos, cycleView, search, clienteFilter, monthFilter, statusFilter, saudeFilter, responsavelFilter, clientes, contratos, getSummary, responsibleDirectory, focusedCycleId]);
  const previewedCycle = previewEnabled && progressPreviewTarget?.empresaId === empresaId
    ? filtered.find((item) => item.id === progressPreviewTarget.id && canPreview(item))
    : null;

  const cycleOwners = useMemo(() => {
    const ids = [...new Set(ciclos.flatMap((cycle) => (
      Array.isArray(cycle.responsaveis_ids) && cycle.responsaveis_ids.length ? cycle.responsaveis_ids : [cycle.responsavel_id].filter(Boolean)
    )))];
    return ids.map((id) => ({ value: String(id), label: responsibleDirectory.find((profile) => profile.id === id)?.nome || "Responsável indisponível" }))
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  }, [ciclos, responsibleDirectory]);

  const handleLifecycleSuccess = async (result) => {
    const keys = cycleCascadeInvalidationKeys(result?.operation);
    // Invalidar primeiro. Antes, o load podia reutilizar o snapshot antigo e
    // a invalidação acontecia só depois, deixando a tela visualmente atrasada.
    await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey, refetchType: "none" })));
    await load();
  };

  const handleCycleStartSuccess = (outcome) => {
    const confirmedTasks = Array.isArray(outcome?.tasks) ? outcome.tasks : [];
    if (confirmedTasks.length) {
      setTarefas((current) => upsertConfirmedRecords(current, confirmedTasks));
    }
    if (outcome?.cycle?.id) {
      setCiclos((current) => upsertConfirmedRecords(current, [outcome.cycle], true));
    }
    // A resposta do write já é a confirmação canônica. O cache compartilhado
    // foi invalidado sem refetch; a próxima leitura fará apenas a conferência.
  };

  const handleEnsureDrive = async (ciclo) => {
    setDriveSyncingId(ciclo.id);
    try {
      const result = await driveService.ensureClientStructure({
        clienteId: ciclo.cliente_id,
        cicloId: ciclo.id,
        mesReferencia: ciclo.mes_referencia,
      });
      if (result?.ciclo?.id) {
        setCiclos((current) => upsertConfirmedRecords(current, [result.ciclo], true));
      }
    } catch (error) {
      window.alert(error.message || "Não foi possível criar a estrutura do Drive.");
    } finally {
      setDriveSyncingId("");
    }
  };

  const activeClientes = useMemo(() => {
    const ids = new Set(ciclos.map((c) => c.cliente_id).filter(Boolean));
    return clientes.filter((c) => ids.has(c.id));
  }, [ciclos, clientes]);

  const getPermanentPortalLink = async (ciclo, options = {}) => {
    const result = await invokeNextOSBackendFunction("cycleShare", {
      operation: "get_or_create",
      cycleId: ciclo.id,
      ...(options.sendWhatsApp ? {
        sendWhatsApp: true,
        shareRequestId: options.shareRequestId,
      } : {}),
    });
    if (!result?.token) throw new Error("Não foi possível gerar o link de acompanhamento.");
    return { result, url: publicUrl(`/portal?c=${encodeURIComponent(ciclo.id)}`) };
  };

  const handleCopyPortalLink = async (ciclo) => {
    // Iniciar ClipboardItem no gesto: no Safari, aguardar o servidor primeiro
    // provoca NotAllowedError mesmo com permissão de cópia.
    const linkPromise = getPermanentPortalLink(ciclo).then(({ url }) => url);
    const copyAttempt = copyDeferredTextFromGesture(linkPromise);
    setCopyingId(ciclo.id);
    try {
      const { copied, text: url } = await copyAttempt;
      if (copied) toast.success("Link do Portal copiado.");
      else {
        setManualCopyUrl(url);
        toast.info("Use o botão Copiar ou selecione o link exibido.");
      }
    } catch (error) {
      toast.error(error?.message || "Não foi possível preparar o link do Portal.");
    } finally {
      setCopyingId("");
    }
  };

  const handleShareCycle = async (ciclo) => {
    const cliente = getCliente(ciclo.cliente_id);
    const phone = normalizeWhatsAppNumber(cliente?.telefone_whatsapp);
    if (!phone) {
      toast.error("Este cliente não possui Telefone / WhatsApp cadastrado.");
      return;
    }

    // O clique em "Enviar WhatsApp" pede uma nova tentativa automática.
    // O identificador permanece igual caso o gateway repita a mesma chamada,
    // evitando mensagem duplicada por retry técnico.
    const shareRequestId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : String(Date.now()) + "-" + Math.random().toString(36).slice(2);
    setSharingId(ciclo.id);
    try {
      const { result, url } = await getPermanentPortalLink(ciclo, { sendWhatsApp: true, shareRequestId });
      setPendingPinShare({
        phone,
        cliente,
        clientId: ciclo.cliente_id,
        url,
        token: result.token,
        initialPin: result.initialPin || "",
        automaticWhatsAppStatus: result.whatsappDeliveryStatus || (result.automaticWhatsApp ? "sent" : "failed"),
      });
    } catch (error) {
      toast.error(portalShareErrorMessage(error));
    } finally {
      setSharingId("");
    }
  };

  return (
    <div className="os-page">
      {/* Header */}
      <ListToolbar title="Ciclos de produção" search={search} onSearchChange={setSearch} searchLabel="Buscar período ou cliente"
        actions={<>{canPerform("create", "CicloMensal") && papel === "admin" ? <button
          aria-label="Novo ciclo de produção"
          title="Novo ciclo de produção"
          onClick={() => setModal({ mode: "create", monthRef: getCurrentMonthRef(), dueDate: getLastDayOfMonth(getCurrentMonthRef()) })}
          className="os-mobile-compact-action flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90"
        >
          <Plus className="h-4 w-4" /> Novo
        </button> : null}</>}
        controls={(<FilterDisclosure
          activeCount={(monthFilter ? 1 : 0) + (clienteFilter !== "todos" ? 1 : 0) + (statusFilter !== "todos" ? 1 : 0) + (saudeFilter !== "todos" ? 1 : 0) + (responsavelFilter !== "todos" ? 1 : 0) + (cycleView !== "active" ? 1 : 0)}
          onClear={() => { setMonthFilter(""); setClienteFilter("todos"); setStatusFilter("todos"); setSaudeFilter("todos"); setResponsavelFilter("todos"); setCycleView("active"); }}
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 text-xs font-medium">
              Mês do período
              <input type="month" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}
                className={inputClass} />
            </label>
            <select value={clienteFilter} onChange={(e) => setClienteFilter(e.target.value)} className={selectClass}>
              <option value="todos">Clientes</option>
              {activeClientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={selectClass}>
              <option value="todos">Status</option>
              {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select value={saudeFilter} onChange={(e) => setSaudeFilter(e.target.value)} className={selectClass}>
              <option value="todos">Saúde</option>
              <option value="saudavel">Saudável</option>
              <option value="atencao">Atenção</option>
              <option value="atrasado">Atrasado</option>
              <option value="bloqueado">Bloqueado</option>
              <option value="concluido">Concluído</option>
            </select>
            <select value={responsavelFilter} onChange={(e) => setResponsavelFilter(e.target.value)} className={selectClass}>
              <option value="todos">Equipe</option>
              <option value="">Sem dono</option>
              {cycleOwners.map((owner) => <option key={owner.value} value={owner.value}>{owner.label}</option>)}
            </select>
            <div className="col-span-2 grid grid-cols-3 rounded-xl border border-border bg-secondary p-1 " aria-label="Visualização dos ciclos">
              <button type="button" onClick={() => setCycleView("active")} className={`rounded-lg px-2 py-2 text-[11px] font-semibold ${cycleView === "active" ? "bg-next-pink text-white" : "text-muted-foreground"}`}>Ativos</button>
              <button type="button" onClick={() => setCycleView("completed")} className={`rounded-lg px-2 py-2 text-[11px] font-semibold ${cycleView === "completed" ? "bg-green-500/15 text-green-400" : "text-muted-foreground"}`}>Concluídos ({stats.concluidos})</button>
              <button type="button" onClick={() => setCycleView("archived")} className={`rounded-lg px-2 py-2 text-[11px] font-semibold ${cycleView === "archived" ? "bg-card text-foreground" : "text-muted-foreground"}`}>Arquivados ({ciclos.filter((item) => item.arquivado === true).length})</button>
            </div>
          </div>
        </FilterDisclosure>)}
      />

      {focusedCycleId ? <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-sm">
        <span>Mostrando o ciclo solicitado. Os filtros gerais ficam suspensos nesta visualização.</span>
        <button type="button" onClick={clearCycleFocus} className="font-semibold text-next-pink">Ver todos os ciclos</button>
      </div> : null}
      {/* Stats */}
      {loadError && <LoadingIssueNotice message={loadError + (hasLoadedCycles ? " Os últimos ciclos confirmados foram preservados." : " Os ciclos não foram apagados.")} loading={loading} onRetry={() => void load()} />}
      {partialLoadErrors.length > 0 && <LoadingIssueNotice message={`Ciclos carregados; dados auxiliares indisponíveis: ${partialLoadErrors.join(", ")}.`} loading={loading} onRetry={() => void load()} />}
      {!focusedCycleId && <MetricGrid className="sm:grid-cols-4" items={[
          { label: "Ativos", value: hasLoadedCycles ? stats.ativos : "—", color: "text-foreground" },
          { label: "Em atenção / risco", value: hasLoadedCycles ? stats.risco : "—", color: "text-yellow-400" },
          { label: "Com prazo vencido", value: hasLoadedCycles ? stats.atrasados : "—", color: "text-red-400" },
          { label: "Concluídos", value: hasLoadedCycles ? stats.concluidos : "—", color: "text-green-400" },
        ]} />}

      {/* Busca principal + filtros avançados recolhíveis */}


      {loading && !hasLoadedCycles ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" />
        </div>
      ) : !hasLoadedCycles ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">Não foi possível consultar a lista. Tente novamente acima; nenhum ciclo foi removido.</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">{focusedCycleId ? "Ciclo solicitado não encontrado ou indisponível." : "Nenhum ciclo de produção encontrado."}</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((ciclo) => {
            const cliente = getCliente(ciclo.cliente_id);
            const contrato = getContrato(ciclo.contrato_id);
            const produto = getProduto(ciclo.produto_id || contrato?.produto_catalogo_id);
            const periodDisplay = cyclePeriodDisplay(ciclo, contrato) || "Período contratual";
            const liveSummary = getSummary(ciclo);
            const summary = ciclo.arquivado === true ? {
              ...liveSummary,
              tasks: {
                completed: Number(ciclo.historico_tarefas_concluidas ?? ciclo.tarefas_concluidas ?? liveSummary.tasks.completed ?? 0),
                total: Number(ciclo.historico_tarefas_total ?? ciclo.total_tarefas ?? liveSummary.tasks.total ?? 0),
              },
              pieces: {
                completed: Number(ciclo.historico_pecas_concluidas ?? liveSummary.pieces.completed ?? 0),
                total: Number(ciclo.historico_pecas_total ?? liveSummary.pieces.total ?? 0),
              },
            } : liveSummary;
            const isAtrasado = summary.health === "atrasado";
            const semTarefas = summary.tasks.total === 0;
            const isArchived = ciclo.arquivado === true;
            const responsible = responsibleIdentity(ciclo, responsibleDirectory, { idField: "responsavel_id", snapshotField: "responsavel_nome_snapshot", legacyField: "" });
            const responsibleIds = Array.isArray(ciclo.responsaveis_ids) && ciclo.responsaveis_ids.length ? ciclo.responsaveis_ids : [ciclo.responsavel_id].filter(Boolean);
            const hasResponsible = responsibleIds.length > 0;
            const responsibleNames = responsibleNamesForRecord(ciclo, responsibleDirectory);
            const cardTitle = cycleCardTitle(ciclo, cliente);
            const clientLabel = clientDisplayName(cliente, "");
            const showClientMeta = Boolean(clientLabel && cardTitle !== clientLabel);
            const roteiroSummary = roteiroSummaryByCycle.get(ciclo.id) || { count: 0, label: "Não gerado", conversaId: "" };
            return (
              <div
                key={ciclo.id}
                className={`os-cycle-card rounded-2xl border bg-card p-5 ${isAtrasado ? "os-cycle-card--alert border-red-500/30" : "border-border"} ${isArchived ? "os-cycle-card--archived" : ""}`}
              >
                {/* Card header */}
                <div className="os-cycle-card-header flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-foreground">{cardTitle}</h3>
                    </div>
                    <div className="mt-1 flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                      {showClientMeta ? <span>{clientLabel}</span> : null}
                      {showClientMeta ? <span>·</span> : null}
                      <span>{periodDisplay} · prazo {formatDateBR(ciclo.prazo_do_mes)}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {hasResponsible
                        ? (responsibleNames.length > 1
                          ? `Responsáveis: ${responsibleNames.join(", ")}`
                          : <>Responsável: <ResponsibleStatus identity={{ ...responsible, name: responsibleNames[0] || responsible.name.replace(/^[a-f0-9]{18,}$/i, "Responsável indisponível") }} compact /></>)
                        : <span className="font-semibold text-amber-400">Responsáveis ainda não definidos</span>}
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className={`rounded-full border px-2 py-1 text-xs font-medium ${SAUDE_COLORS[summary.health] || "border-border text-muted-foreground"}`}>{SAUDE_LABELS[summary.health] || summary.health}</span>
                    {papel === "admin" ? <CompactActionsMenu items={isArchived ? [
                      { key: "restore", label: "Restaurar ciclo", icon: RotateCcw, onSelect: () => setLifecycleDialog({ action: "restore", ciclo }) },
                      { key: "separator-delete", separator: true },
                      { key: "delete", label: "Excluir permanentemente", icon: Trash2, danger: true, onSelect: () => setLifecycleDialog({ action: "purge", ciclo }) },
                    ] : [
                      { key: "edit", label: "Editar ciclo", icon: Pencil, onSelect: () => setModal({ ...ciclo, mode: "edit" }) },
                      { key: "archive", label: "Arquivar ciclo", icon: Archive, onSelect: () => setLifecycleDialog({ action: "archive", ciclo }) },
                    ]} /> : null}
                  </div>
                </div>

                {/* Alerts */}
                {semTarefas && !isArchived && !hasResponsible ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2.5 text-xs">
                    <span className="text-amber-300">Ciclo criado automaticamente. Defina os responsáveis para iniciar a produção.</span>
                    {papel === "admin" ? (
                      <button type="button" onClick={() => setModal({ ...ciclo, mode: "edit" })} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 font-semibold text-amber-300 transition hover:bg-amber-400/15">
                        <Pencil className="h-3.5 w-3.5" /> Definir responsáveis
                      </button>
                    ) : null}
                  </div>
                ) : semTarefas && !isArchived ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-next-pink/20 bg-next-pink/[0.04] px-3 py-2.5 text-xs">
                    <span className="text-muted-foreground">Pronto para organizar a produção.</span>
                    <button type="button" onClick={() => setTarefasDialog({ ciclo, produto })} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-next-pink px-3 py-2 font-semibold text-white transition hover:bg-next-pink/85">
                      <CheckSquare className="h-3.5 w-3.5" /> Iniciar produção
                    </button>
                  </div>
                ) : null}
                {ciclo.status_override_ativo ? (
                  <div className="mt-3 rounded-xl border border-orange-500/20 bg-orange-500/10 px-3 py-2 text-xs text-orange-300">
                    Status ajustado manualmente
                    {ciclo.status_automatico_calculado && ciclo.status_automatico_calculado !== ciclo.status_do_ciclo
                      ? ` · Status sugerido pelo sistema: ${ciclo.status_automatico_calculado.replaceAll("_", " ")}`
                      : ""}
                  </div>
                ) : null}

                <div className="mt-3">
                  <DriveFolderLink
                    url={ciclo.pasta_drive || (ciclo.driveFolderId ? `https://drive.google.com/drive/folders/${ciclo.driveFolderId}` : "")}
                    label={`Drive · ${periodDisplay || ciclo.mes_referencia || "período"}`}
                    loading={driveSyncingId === ciclo.id}
                    onCreate={Number(ciclo.driveStructureVersion || 0) < 8 || ciclo.driveStructureStatus === "error" || !ciclo.driveFolderId ? () => void handleEnsureDrive(ciclo) : undefined}
                    createLabel={ciclo.driveStructureStatus === "error" ? "Tentar preparar pasta novamente" : ciclo.driveFolderId ? "Atualizar pasta do Drive" : "Criar pasta no Drive"}
                  />
                </div>

                {/* Progress */}
                <div className="os-cycle-progress mt-4">
                  <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
                    <span>Andamento da produção</span>
                    <span className="font-medium text-foreground">{ciclo.percentual_do_ciclo || 0}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-foreground/10">
                    <div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan transition-all" style={{ width: `${ciclo.percentual_do_ciclo || 0}%` }} />
                  </div>
                </div>

                {canPreview(ciclo) ? (
                  <button type="button" aria-label={"Prévia de progresso: " + cardTitle}
                    onClick={() => setProgressPreviewTarget({ id: ciclo.id, empresaId })}
                    className="mt-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground">
                    Prévia do progresso
                  </button>
                ) : null}

                {/* Info grid */}
                <div className="os-cycle-info-grid mt-4 grid grid-cols-2 gap-2">
                  <Info
                    label="Status"
                    value={STATUS_LABELS[cycleWorkflowStatus(ciclo.status_do_ciclo)]}
                    badgeClass={STATUS_COLORS[cycleWorkflowStatus(ciclo.status_do_ciclo)]}
                  />
                  <Info
                    label="Roteiros"
                    value={roteiroSummary.label}
                    icon={<FileText className="h-4 w-4 text-next-pink" />}
                    to={!isArchived && (roteiroSummary.count > 0 || roteiroSummary.label === "Gerado") ? cycleDeliverablesHref(ciclo.id) : ""}
                    title={roteiroSummary.count > 0 || roteiroSummary.label === "Gerado" ? "Abrir os entregáveis do ciclo com seus roteiros e legendas" : "Nenhum roteiro vinculado a este ciclo"}
                  />
                  <Info
                    label="Tarefas"
                    value={`${summary.tasks.completed}/${summary.tasks.total}`}
                    icon={<CheckSquare className="h-4 w-4 text-next-cyan" />}
                    to={!isArchived ? `/os/tarefas?ciclo=${encodeURIComponent(ciclo.id)}` : ""}
                    title="Abrir tarefas deste ciclo"
                  />
                  <Info
                    label="Entregas"
                    value={`${summary.pieces.completed}/${summary.pieces.total}`}
                    icon={<Layers className="h-4 w-4 text-next-purple" />}
                    to={!isArchived ? cycleDeliverablesHref(ciclo.id) : ""}
                    title="Abrir entregáveis deste ciclo"
                  />
                </div>
                <p className={`mt-2 text-xs ${summary.overdue || summary.blocked ? "text-red-400" : "text-muted-foreground"}`}>{formatCycleOperationalIssues(summary)}</p>

                {!isArchived ? (
                  <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                    <button
                      type="button"
                      onClick={() => void handleCopyPortalLink(ciclo)}
                      disabled={copyingId === ciclo.id || sharingId === ciclo.id}
                      className="inline-flex items-center gap-2 rounded-xl border border-border/70 bg-secondary/55 px-3 py-2 text-xs font-semibold text-muted-foreground/75 transition hover:border-border hover:bg-secondary/80 hover:text-muted-foreground disabled:opacity-50"
                      title="Copiar somente o link direto do Portal do Cliente"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copyingId === ciclo.id ? "Copiando..." : "Copiar link"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareCycle(ciclo)}
                      disabled={sharingId === ciclo.id || copyingId === ciclo.id}
                      className="os-action-whatsapp inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition disabled:opacity-50"
                      title="Enviar pelo WhatsApp uma mensagem personalizada com o link do Portal do Cliente"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      {sharingId === ciclo.id ? "Enviando..." : "Enviar WhatsApp"}
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {previewedCycle ? (
        <NativeCycleProgressPreview key={JSON.stringify([empresaId, previewedCycle.id])}
          empresaId={empresaId} cycleId={previewedCycle.id}
          enableCycleConfirmation={papel === "admin" && import.meta.env.VITE_NEXTOS_CYCLE_CONFIRMATION_QA === "true"}
          onSaved={load} onClose={() => setProgressPreviewTarget(null)} />
      ) : null}

      {modal ? <CicloModal modal={modal} contratos={contratos} clientes={clientes} catalogo={catalogo} papel={papel} onClose={() => setModal(null)} onSave={load} /> : null}

      {tarefasDialog && (
        <GerarTarefasCicloDialog
          ciclo={tarefasDialog.ciclo}
          produto={tarefasDialog.produto}
          onClose={() => setTarefasDialog(null)}
          onSuccess={handleCycleStartSuccess}
        />
      )}

      {lifecycleDialog ? (
        <CycleLifecycleDialog
          action={lifecycleDialog.action}
          ciclo={lifecycleDialog.ciclo}
          open
          onOpenChange={(open) => { if (!open) setLifecycleDialog(null); }}
          onSuccess={handleLifecycleSuccess}
        />
      ) : null}

      {pendingPinShare ? (
        <PortalShareDialog
          key={pendingPinShare.clientId + ":" + pendingPinShare.token}
          share={pendingPinShare}
          onClose={() => setPendingPinShare(null)}
        />
      ) : null}

      {manualCopyUrl ? (
        <div className="fixed inset-0 z-[800] flex items-center justify-center bg-black/75 p-4">
          <div role="dialog" aria-modal="true" aria-label="Copiar link do Portal do Cliente"
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <p className="text-base font-bold">Link do Portal</p>
              <button type="button" aria-label="Fechar janela de cópia" onClick={() => setManualCopyUrl("")}
                className="rounded-lg border border-border p-2 text-muted-foreground"><X className="h-4 w-4" /></button>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              O navegador bloqueou a cópia automática. Toque em Copiar novamente ou mantenha o dedo sobre o link para selecionar e copiar.
            </p>
            <input aria-label="Link permanente para copiar" type="text" readOnly value={manualCopyUrl}
              onFocus={(event) => event.currentTarget.select()}
              onClick={(event) => event.currentTarget.select()}
              className="mt-3 w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground" />
            <button type="button" onClick={() => void copyTextToClipboard(manualCopyUrl).then((ok) => {
              if (ok) { toast.success("Link copiado."); setManualCopyUrl(""); }
              else toast.info("Selecione o campo e copie pelo menu do navegador.");
            })} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-3 text-sm font-semibold text-white">
              <Copy className="h-4 w-4" /> Copiar link
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ── Modal ───────────────────────────────────────────────── */
function CicloModal({ modal, contratos, clientes, catalogo, papel, onClose, onSave }) {
  const [form, setForm] = useState(
    modal.mode === "edit"
      ? modal
      : {
          contractId: "",
          monthRef: modal.monthRef || getCurrentMonthRef(),
          startDate: modal.startDate || "",
          endDate: modal.endDate || "",
          dueDate: modal.dueDate || "",
          responsavelId: "",
          responsaveisIds: [],
        },
  );
  const [saving, setSaving] = useState(false);
  const [driveWarning, setDriveWarning] = useState("");
  const [createdCycle, setCreatedCycle] = useState(null);

  const selectedContract = contratos.find((item) => item.id === (form.contractId || form.contrato_id));
  const selectedClient = clientes.find((item) => item.id === (selectedContract?.cliente_id || form.cliente_id));
  const selectedProduct = catalogo.find((item) => item.id === (selectedContract?.produto_catalogo_id || form.produto_id));
  const storedPeriod = modal.mode === "edit" ? contractCyclePeriodForCycle(form, selectedContract) : null;
  const editStartDate = form.periodo_inicio || storedPeriod?.startDate || "";
  const editEndDate = form.periodo_fim || storedPeriod?.endDate || "";
  useEffect(() => {
    if (modal.mode === "edit" || !selectedContract) return;
    const period = contractCyclePeriodForDate(selectedContract) || contractCyclePeriodForMonth(selectedContract, form.monthRef);
    if (!period) return;
    setForm((current) => {
      if (current.startDate && current.endDate) return current;
      return { ...current, monthRef: period.monthRef,
        startDate: period.startDate, endDate: period.endDate, dueDate: period.endDate };
    });
  }, [modal.mode, selectedContract?.id, selectedContract?.data_inicio, selectedContract?.data_fim]); // eslint-disable-line react-hooks/exhaustive-deps
  const requestedEndDate = modal.mode === "edit" ? editEndDate : form.endDate;
  const contractEndDate = String(selectedContract?.data_fim || "").slice(0, 10);
  const hasAutomaticRenewal = selectedContract?.renovacao === true || selectedContract?.regra_renovacao === "automatica";
  const needsContractRenewal = Boolean(
    selectedContract
    && requestedEndDate
    && contractEndDate
    && requestedEndDate > contractEndDate
    && !hasAutomaticRenewal,
  );

  const contractOptions = contratos
    .filter((item) => item.arquivado !== true && item.status_contrato === "ativo" && item.tipo_valor !== "total")
    .sort((a, b) => a.nome_contrato.localeCompare(b.nome_contrato))
    .map((contrato) => ({
      value: contrato.id,
      label: contrato.nome_contrato,
      description: [contrato.codigo_contrato, clientes.find((item) => item.id === contrato.cliente_id)?.nome].filter(Boolean).join(" • "),
    }));

  const updateEditPeriod = (field, value) => {
    setForm((current) => {
      const next = { ...current, [field]: value };
      const startDate = field === "periodo_inicio" ? value : editStartDate;
      const endDate = field === "periodo_fim" ? value : editEndDate;
      if (/^Ciclo .+ - /i.test(String(current.nome_ciclo || "")) && startDate && endDate && startDate <= endDate) {
        next.nome_ciclo = cycleNameForPeriod({ startDate, endDate },
          selectedClient?.nome || selectedContract?.nome_contrato || "Cliente");
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setDriveWarning("");
    try {
      validateOperationalCycleDates(
        modal.mode === "edit" ? editStartDate : form.startDate,
        modal.mode === "edit" ? editEndDate : form.endDate,
        modal.mode === "edit" ? form.prazo_do_mes : form.dueDate,
      );
      let cycleForDrive;
      if (modal.mode === "edit") {
        const editableData = {
          nome_ciclo: form.nome_ciclo,
          periodo_inicio: editStartDate,
          periodo_fim: editEndDate,
          prazo_do_mes: form.prazo_do_mes,
          status_do_ciclo: form.status_do_ciclo,
          observacoes_pendencias: form.observacoes_pendencias,
          descricao: form.descricao,
          responsavel_id: (form.responsaveis_ids?.[0] || form.responsavel_id || ""),
          responsaveis_ids: Array.isArray(form.responsaveis_ids) && form.responsaveis_ids.length ? form.responsaveis_ids : [form.responsavel_id].filter(Boolean),
        };
        if (papel === "admin") {
          Object.assign(editableData, {
            mes_referencia: form.mes_referencia,
            cliente_id: form.cliente_id,
            contrato_id: form.contrato_id,
            produto_id: form.produto_id,
            orcamento: form.orcamento !== undefined && form.orcamento !== "" ? Number(form.orcamento) : undefined,
          });
        }
        const commandResult = await atualizarCiclo(form.id, editableData);
        cycleForDrive = unwrapCommandResult(commandResult);
        for (const warning of commandResult.meta?.warnings || []) toast.warning(warning);
      } else {
        const result = await createCycleFlowFromContract({
          contractId: form.contractId,
          monthRef: form.startDate?.slice(0, 7) || form.monthRef,
          startDate: form.startDate,
          endDate: form.endDate,
          dueDate: form.dueDate,
          operationalOnly: papel !== "admin",
          responsavelId: form.responsaveisIds?.[0] || form.responsavelId,
          responsaveisIds: form.responsaveisIds || [],
          prepareDrive: false,
        });
        cycleForDrive = result.cycle;
        setCreatedCycle(result.cycle);
        if (cycleForDrive?.id && cycleForDrive?.cliente_id) {
          void driveService.ensureClientStructure({
            clienteId: cycleForDrive.cliente_id,
            cicloId: cycleForDrive.id,
            mesReferencia: cycleForDrive.mes_referencia,
          }).then(() => {
            void onSave();
          }).catch((error) => {
            toast.warning(error?.message || "Ciclo criado. A estrutura do Drive ainda não ficou pronta.");
            void onSave();
          });
        }
      }
      if (cycleForDrive && modal.mode === "edit") {
        void driveService.ensureClientStructure({
          clienteId: cycleForDrive.cliente_id,
          cicloId: cycleForDrive.id,
          mesReferencia: cycleForDrive.mes_referencia,
        }).then((driveResult) => {
          if (driveResult?.ciclo) setForm((current) => ({ ...current, ...driveResult.ciclo }));
          void onSave();
        }).catch((error) => {
          toast.warning(error.message || "O ciclo foi salvo, mas a estrutura do Drive ainda não ficou pronta.");
        });
      }
      void onSave();
      onClose();
    } catch (error) {
      window.alert(error.message || "Não foi possível salvar o ciclo.");
    } finally {
      setSaving(false);
    }
  };

  const handleRetryDrive = async () => {
    const target = createdCycle || form;
    if (!target?.id || !target?.cliente_id) return;
    setSaving(true);
    try {
      const result = await driveService.ensureClientStructure({
        clienteId: target.cliente_id,
        cicloId: target.id,
        mesReferencia: target.mes_referencia,
      });
      const updated = { ...target, ...(result?.ciclo || {}) };
      setCreatedCycle(updated);
      setForm((current) => ({ ...current, ...updated }));
      setDriveWarning("");
      void onSave();
      onClose();
    } catch (error) {
      setDriveWarning(error.message || "Não foi possível criar a estrutura do Drive.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="os-modal-panel max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-black text-foreground">{modal.mode === "edit" ? "Editar ciclo" : "Novo ciclo"}</h2>
          <button onClick={onClose} className="text-foreground/40 transition-colors hover:text-foreground"><X className="h-5 w-5" /></button>
        </div>

        {modal.mode === "edit" ? (
          <div className="space-y-3">
            <Field label="Nome do ciclo">
              <input value={form.nome_ciclo || ""} onChange={(event) => setForm((current) => ({ ...current, nome_ciclo: event.target.value }))} className={inputClass} />
            </Field>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Field label="Início do ciclo *">
                <input aria-label="Início do ciclo" type="date" value={editStartDate}
                  onChange={(event) => updateEditPeriod("periodo_inicio", event.target.value)} className={inputClass} />
              </Field>
              <Field label="Fim do período *">
                <input aria-label="Fim do período" type="date" min={editStartDate} value={editEndDate}
                  onChange={(event) => updateEditPeriod("periodo_fim", event.target.value)} className={inputClass} />
              </Field>
              <Field label="Data limite do ciclo *">
                <input aria-label="Data limite do ciclo" type="date" min={editStartDate} value={form.prazo_do_mes || ""}
                  onChange={(event) => setForm((current) => ({ ...current, prazo_do_mes: event.target.value }))} className={inputClass} />
              </Field>
              <Field label="Status">
                <select value={cycleWorkflowStatus(form.status_do_ciclo || "planejamento")} onChange={(event) => setForm((current) => ({ ...current, status_do_ciclo: event.target.value }))} className={inputClass}>
                  {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
            </div>
            <DriveFolderLink
              url={form.pasta_drive || (form.driveFolderId ? `https://drive.google.com/drive/folders/${form.driveFolderId}` : "")}
              label="Pasta do ciclo"
              description="Este link é gerado automaticamente a partir do período do ciclo e não pode ser editado."
              loading={saving}
              onCreate={Number(form.driveStructureVersion || 0) < 8 || form.driveStructureStatus === "error" || !form.driveFolderId ? () => void handleRetryDrive() : undefined}
              createLabel={form.driveStructureStatus === "error" ? "Tentar criar estrutura novamente" : form.driveFolderId ? "Atualizar estrutura do Drive" : "Criar estrutura do Drive"}
            />
            <Field label="Observações / pendências">
              <textarea rows={4} value={form.observacoes_pendencias || ""} onChange={(event) => setForm((current) => ({ ...current, observacoes_pendencias: event.target.value }))} className={`${inputClass} resize-none`} />
            </Field>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label="Contrato base *">
              <SearchableSelect
                value={form.contractId || ""}
                onChange={(value) => setForm((current) => ({
                  ...current, contractId: value, monthRef: "", startDate: "", endDate: "", dueDate: "",
                }))}
                options={contractOptions}
                placeholder="Buscar contrato..."
                searchPlaceholder="Digite o nome ou código do contrato..."
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Field label="Início do ciclo *">
                <input type="date" aria-label="Início do ciclo" value={form.startDate || ""}
                  onChange={(event) => setForm((current) => ({ ...current, startDate: event.target.value }))} className={inputClass} />
              </Field>
              <Field label="Fim do período *">
                <input type="date" aria-label="Fim do período" min={form.startDate || undefined} value={form.endDate || ""}
                  onChange={(event) => setForm((current) => ({ ...current, endDate: event.target.value }))} className={inputClass} />
              </Field>
              <Field label="Data limite do ciclo *">
                <input type="date" aria-label="Data limite do ciclo" min={form.startDate || undefined} value={form.dueDate || ""}
                  onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} className={inputClass} />
              </Field>
            </div>
            <div className="rounded-2xl border border-border bg-secondary p-4">
              <p className="text-sm font-semibold text-foreground">Prévia do fluxo que será criado</p>
              <p className="mt-1 text-sm text-muted-foreground">Cliente: <strong className="text-foreground">{selectedClient?.nome || "—"}</strong></p>
              <p className="text-sm text-muted-foreground">Plano: <strong className="text-foreground">{selectedProduct?.nome_produto || "—"}</strong></p>
              <p className="text-sm text-muted-foreground">Período: <strong className="text-foreground">{form.startDate && form.endDate ? formatCyclePeriodCompact({ startDate: form.startDate, endDate: form.endDate }) : "—"}</strong></p>
            </div>
          </div>
        )}

        {needsContractRenewal ? (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-4 text-yellow-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="text-sm font-semibold">Contrato fora da vigência deste ciclo</p>
              <p className="mt-1 text-xs leading-relaxed">
                O contrato terminou em {formatDateBR(selectedContract.data_fim)} e está sem renovação automática.
                O ciclo pode continuar operacionalmente, mas novas cobranças não serão geradas até o contrato ser regularizado ou renovado.
              </p>
            </div>
          </div>
        ) : null}

        <div className="mt-4">
          <CycleResponsibilityFields
            responsibleId={modal.mode === "edit" ? form.responsavel_id : form.responsavelId}
            onResponsibleChange={(responsibleId) => setForm((current) => modal.mode === "edit" ? { ...current, responsavel_id: responsibleId } : { ...current, responsavelId: responsibleId })}
            responsibleIds={modal.mode === "edit"
              ? (Array.isArray(form.responsaveis_ids) && form.responsaveis_ids.length ? form.responsaveis_ids : [form.responsavel_id].filter(Boolean))
              : (form.responsaveisIds || [])}
            onResponsibleIdsChange={(responsaveisIds) => setForm((current) => modal.mode === "edit"
              ? { ...current, responsaveis_ids: responsaveisIds, responsavel_id: responsaveisIds[0] || "" }
              : { ...current, responsaveisIds, responsavelId: responsaveisIds[0] || "" })}
            disabled={saving}
          />
        </div>

        {driveWarning ? (
          <div className="mt-4 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-4 text-sm text-yellow-300">
            <p>{driveWarning}</p>
            <button
              type="button"
              onClick={() => void handleRetryDrive()}
              disabled={saving}
              className="mt-3 rounded-lg border border-yellow-500/30 px-3 py-2 text-xs font-semibold hover:bg-yellow-500/10 disabled:opacity-50"
            >
              {saving ? "Tentando novamente..." : "Tentar criar estrutura novamente"}
            </button>
          </div>
        ) : null}

        <div className="mt-6 flex items-center justify-end gap-3">
          <div className="flex gap-3">
            <button onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60">Cancelar</button>
            <button onClick={() => void handleSave()} disabled={saving || Boolean(createdCycle) || (modal.mode === "edit" ? !(form.responsaveis_ids?.length || form.responsavel_id) : !form.contractId || !(form.responsaveisIds?.length || form.responsavelId))} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? "Salvando..." : createdCycle ? "Ciclo criado" : modal.mode === "edit" ? "Salvar ciclo" : "Criar ciclo"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Info({ label, value, icon, badgeClass, highlight, to = "", title = "" }) {
  const content = (
    <>
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        {icon}
        {badgeClass ? (
          <span className={`rounded-full border px-2 py-0.5 text-xs capitalize ${badgeClass}`}>{value}</span>
        ) : (
          <p className={`text-xs font-medium ${highlight ? "text-yellow-400" : "text-foreground"}`}>{value}</p>
        )}
      </div>
    </>
  );
  const className = `rounded-xl border p-3 ${highlight ? "border-yellow-500/20 bg-yellow-500/5" : "border-border bg-secondary"}`;
  if (to) {
    return (
      <Link to={to} title={title} className={`${className} transition hover:border-next-cyan/30 hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-cyan/40`}>
        {content}
      </Link>
    );
  }
  return <div className={className}>{content}</div>;
}

const inputClass = "w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none placeholder:text-muted-foreground";
const selectClass = "rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground w-full xl:w-auto focus:border-next-pink/50 focus:outline-none";
