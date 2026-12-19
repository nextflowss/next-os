// @ts-nocheck
import { ListToolbar } from "@/components/os/ListToolbar";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { readOperationalResource, operationalKey, OPERATIONAL_STALE_MS } from "@/services/access/operational-reads";
import { subscribeOperationalChanges } from "@/services/access/operational-cache";
import { recordPerformanceMetric } from "@/services/diagnostics/performance-metrics.service";
import { alterarStatusTarefaManualmente, arquivarTarefa, atualizarTarefa, concluirTarefa, criarTarefa, reabrirTarefa } from "@/commands/producao/tarefa.commands";
import { AlertTriangle, Bot, CalendarDays, CheckSquare, ChevronDown, ChevronRight, Eye, FileText, FolderOpen, Loader2, MessageCircle, MoreHorizontal, Play, Plus, Sparkles, Square, Wand2, X } from "lucide-react";
import { OrganizarBriefingIAModal } from "@/features/os/shared/OrganizarBriefingIAModal";
import { RevisarTarefaIAModal } from "@/features/os/shared/RevisarTarefaIAModal";
import { TASK_STATUS_LABELS, TASK_STATUS_OPTIONS } from "@/lib/next-os-constants";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { unwrapCommandResult } from "@/services/core/command-result";
import { MetricGrid } from "@/components/os/MetricGrid";
import LoadingIssueNotice from "@/components/os/LoadingIssueNotice";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { DriveUploadButton } from "@/components/os/DriveUploadButton";
import { useEnsureDriveStructureMutation } from "@/hooks/next-os/useNextOS";
import { getLatestProductionScriptLink, getTaskDriveShortcuts, resolveDriveFolderForTask, resolveDriveUploadTarget } from "@/services/drive/driveFolders";
import { getEffectiveTaskStatus, getTaskBlockers } from "@/services/producao/production-state";
import { productionStateService, resumePendingProductionTaskSync } from "@/services/producao/production-state.service";
import { useAuth } from "@/lib/AuthContext";
import { appParams } from "@/lib/app-params";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { useResponsibleDirectory } from "@/hooks/next-os/useNextOS";
import { recommendedCategoryForTaskType, responsibleIdentity } from "@/lib/responsible-users";
import { formatDateBR } from "@/lib/date-format";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";
import { AgendaTaskModal, agendaSummary, WeeklyTaskAgenda } from "@/features/os/tarefas/TaskAgenda";
import { OperationalCycleTaskModal, isOperationalCycleTask } from "@/features/os/tarefas/OperationalCycleTaskModal";
import { formControlClassName } from "@/components/shared/FormField";
import { FilterDisclosure } from "@/components/os/FilterDisclosure";
import { daysBefore, localDateKey, recordMatchesDateRange } from "@/features/os/shared/operational-date-range";
import { areTaskCompletionReferencesReady, getTaskCompletionRequirements, isAutoCompletableOperationalTask } from "@/services/producao/task-completion-rules";
import { clientDisplayName } from "@/lib/client-display";
import { changedTaskFields, nativeProjectTaskIntent, taskEditablePayload, rowsAfterRead, taskProjectCreationContext } from "@/features/os/tarefas/task-state-consistency";
import { confirmTaskWrite, mayHaveCommittedTaskWrite } from "@/services/producao/task-write-confirmation";
import { authorizedDataService, getAuthorizedDeliveryGeneration } from "@/services/access/access.service";
import { canQuickStartTask, inProgressTaskPatch, startTaskFast } from "@/services/producao/quick-task-status.service";
import { NativeThreeStageChecklist } from "@/features/os/tarefas/NativeThreeStageChecklist";
import { TaskTimeTrackingPanel } from "@/features/os/tarefas/TaskTimeTrackingPanel";
import { summarizeTaskProgress, taskProgressState } from "@/features/os/tarefas/task-progress";

const STATUS_C = {
  pendente: "bg-muted text-muted-foreground border-border",
  em_andamento: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  bloqueada: "bg-orange-500/10 text-orange-400 border-orange-500/20",
  concluida: "bg-green-500/10 text-green-400 border-green-500/20",
  cancelada: "bg-red-500/10 text-red-400 border-red-500/20",
};

const PRIORITY_META = {
  baixa: { label: "Baixa", className: "border-border bg-secondary/60 text-muted-foreground" },
  normal: { label: "Normal", className: "border-border bg-secondary/60 text-muted-foreground" },
  alta: { label: "Alta", className: "border-amber-500/25 bg-amber-500/10 text-amber-400" },
  urgente: { label: "Urgente", className: "border-red-500/25 bg-red-500/10 text-red-400" },
};

function taskResponsibleKeys(task) {
  const ids = Array.isArray(task?.responsaveis_ids) && task.responsaveis_ids.length
    ? task.responsaveis_ids
    : [task?.responsavel_id].filter(Boolean);
  if (ids.length) return [...new Set(ids.map(String))];
  return task?.responsavel ? [`legacy:${task.responsavel}`] : [];
}

function taskResponsibleNames(task, directory) {
  return taskResponsibleKeys(task).map((key) => {
    if (key.startsWith("legacy:")) return key.slice(7);
    return directory.find((profile) => profile.id === key)?.nome || key;
  });
}

function whatsappHref(value = "", message = "") {
  let digits = String(value || "").replace(/\D/g, "");
  if ([10, 11].includes(digits.length)) digits = `55${digits}`;
  if (!digits) return "";
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

function monthlyBriefingMessage(cliente, ciclo, contrato) {
  const periodLabel = cyclePeriodDisplay(ciclo, contrato, "numeric") || "próximo período";
  const firstName = String(cliente?.nome || "").trim().split(/\s+/)[0] || "tudo bem";
  return `Olá, ${firstName}! 👋\n\nVamos preparar os vídeos do período *${periodLabel}*. Conta pra gente o que está acontecendo no seu negócio:\n\n*1. Qual é a sua principal prioridade neste período?*\nPor exemplo: fazer mais pessoas conhecerem a empresa, trazer clientes para a loja ou receber mais contatos no WhatsApp. Escolha o que é mais importante agora.\n\n*2. O que você quer destacar nos vídeos?*\nPode indicar até 3 produtos, serviços ou assuntos. Se tiver promoção, lançamento ou evento, mande os detalhes, incluindo valores e datas quando houver.\n\n*3. O que os clientes mais perguntam ou comentam no atendimento?*\nConte 1 ou 2 situações reais. Pode ser uma dúvida, reclamação ou algo que faz a pessoa desistir da compra. Vale contar do jeito que o cliente falou.\n\n*4. O que conseguimos mostrar na gravação?*\nPode ser um produto funcionando, um bastidor, um resultado real ou uma história de cliente. Diga também quem pode participar.\n\n*5. Tem algo que não podemos falar ou mostrar?*\nAlgum preço, pessoa, informação ou assunto que devemos evitar?\n\nPode responder por número, em *texto ou áudio*. Se não souber algum ponto, pode dizer “preciso de sugestão”.\n\nSe tiver algum vídeo que gostou, mande também. *Você conta o que acontece no negócio; a Next organiza as ideias e prepara os roteiros.* 🙌`;
}

function isBriefingContactTask(task = {}) {
  return Number(task.ordem || 0) === 1 || task.tipo === "briefing" || /coletar .*pauta|briefing.*mês/i.test(String(task.titulo || ""));
}

function recordingSchedulingMessage(cliente, ciclo, event, contrato) {
  const firstName = String(cliente?.nome || "").trim().split(/\s+/)[0] || "tudo bem";
  const scheduledDate = event?.data ? formatDateBR(event.data) : "";
  const scheduledTime = String(event?.hora_inicio || "").trim();
  const scheduleLabel = [scheduledDate, scheduledTime ? `às ${scheduledTime}` : ""].filter(Boolean).join(" ");

  if (scheduleLabel) {
    return `Olá, ${firstName}! 👋\n\nSua gravação está agendada para *${scheduleLabel}*. Podemos confirmar esse horário?\n\nSe precisar ajustar, me avise por aqui.`;
  }

  const periodLabel = cyclePeriodDisplay(ciclo, contrato, "numeric");
  return `Olá, ${firstName}! 👋\n\nVamos agendar a gravação${periodLabel ? ` do período *${periodLabel}*` : ""}. Qual dia e horário funcionam melhor para você?`;
}

function isSchedulingTask(task = {}) {
  const title = String(task.titulo || "");
  return (task.tipo === "gravacao" && /agendar|agenda|data\/hora|lista de takes/i.test(title))
    || (task.tipo === "publicacao" && /agendar|agenda|publica/i.test(title));
}

function taskSupportsAgenda(task = {}) {
  return isSchedulingTask(task) || ["gravacao", "publicacao"].includes(String(task.tipo || ""));
}

function taskAgendaEvents(task = {}, agenda = []) {
  const taskId = String(task.id || "");
  const cycleId = String(task.ciclo_mensal_id || "");
  const taskType = String(task.tipo || "");

  return agenda
    .filter((item) => {
      if (item?.arquivado === true || item?.status === "cancelado") return false;
      if (String(item?.tarefa_id || "") === taskId) return true;
      if (!cycleId || String(item?.ciclo_mensal_id || "") !== cycleId) return false;
      return ["gravacao", "publicacao"].includes(taskType) && String(item?.tipo || "") === taskType;
    })
    .sort((a, b) => `${b.data || ""} ${b.hora_inicio || ""}`.localeCompare(`${a.data || ""} ${a.hora_inicio || ""}`));
}

function isRoteiroTask(task = {}) {
  return task.tipo === "roteiro" || /criar|preparar.*roteiro|roteiros? .*ia/i.test(String(task.titulo || ""));
}

function roteiroWorkspaceHref(cliente, ciclo) {
  const params = new URLSearchParams();
  if (cliente?.id) params.set("cliente", cliente.id);
  if (ciclo?.id) params.set("ciclo", ciclo.id);
  return `/os/roteiros${params.toString() ? `?${params.toString()}` : ""}`;
}

function compactCycleLabel(ciclo, contrato) {
  return cyclePeriodDisplay(ciclo, contrato, "compact") || "Período contratual";
}

const PIECE_TYPE_META = {
  reels: { label: "Reels", className: "border-next-pink/25 bg-next-pink/10 text-next-pink" },
  video_curto: { label: "Vídeo curto", className: "border-next-pink/25 bg-next-pink/10 text-next-pink" },
  storytelling: { label: "Storytelling", className: "border-violet-400/25 bg-violet-400/10 text-violet-300" },
  criativo_campanha: { label: "Vídeo / Criativo", className: "border-orange-400/25 bg-orange-400/10 text-orange-300" },
  video_institucional: { label: "Vídeo", className: "border-next-cyan/25 bg-next-cyan/10 text-next-cyan" },
  carrossel: { label: "Carrossel", className: "border-blue-400/25 bg-blue-400/10 text-blue-300" },
  arte_estatica: { label: "Arte", className: "border-fuchsia-400/25 bg-fuchsia-400/10 text-fuchsia-300" },
  stories: { label: "Stories", className: "border-purple-400/25 bg-purple-400/10 text-purple-300" },
  capa: { label: "Capa", className: "border-sky-400/25 bg-sky-400/10 text-sky-300" },
  thumbnail: { label: "Thumbnail", className: "border-sky-400/25 bg-sky-400/10 text-sky-300" },
  foto: { label: "Foto", className: "border-yellow-400/25 bg-yellow-400/10 text-yellow-300" },
  outro: { label: "Outro", className: "border-border bg-secondary text-muted-foreground" },
};

function pieceTypeMeta(piece = {}) {
  return PIECE_TYPE_META[String(piece?.tipo_de_peca || "")] || PIECE_TYPE_META.outro;
}

function pieceTaskContext(piece = {}) {
  const title = String(piece?.tema_titulo || "").trim();
  return title || "Tema ainda não definido";
}

function macroStageForTask(task = {}) {
  const order = Number(task?.ordem || 0);
  if (order === 1 || order === 2 || ["briefing", "planejamento"].includes(String(task?.tipo || ""))) {
    return { key: "briefing", ordem: 1, titulo: "Briefing e pautas" };
  }
  if (order === 3 || task?.tipo === "roteiro") return { key: "roteiros", ordem: 2, titulo: "Roteiros" };
  if ([4, 5].includes(order) || task?.tipo === "gravacao") return { key: "gravacao", ordem: 3, titulo: "Gravação" };
  if (order === 6 || task?.tipo === "edicao") return { key: "edicao", ordem: 4, titulo: "Edição" };
  if (order === 7 || task?.tipo === "publicacao") return { key: "publicacao", ordem: 5, titulo: "Publicação" };
  return { key: `outro-${order || "x"}`, ordem: order || 99, titulo: String(task?.titulo || "Outras tarefas") };
}

function taskDriveIsUseful(task = {}) {
  const type = String(task.tipo || "").toLowerCase();
  const title = String(task.titulo || "").toLowerCase();
  if (["roteiro", "edicao", "producao", "revisao", "aprovacao", "publicacao", "material_fotografico"].includes(type)) return true;
  if (type === "gravacao") {
    if (/agendar|agenda|data\/hora|lista de takes/.test(title)) return false;
    return /realizar|grava|bruto|captar|captação|filmagem|selecion|seleção|selecao|separar.*edição|separar.*edicao/.test(title);
  }
  return false;
}

export default function OSTarefas() {
  const { canPerform, nativeCapabilities, empresaId, switchingWorkspace } = useAuth();
  const manualAgenda = nativeCapabilities?.manualAgenda || null;
  const responsibleDirectoryQuery = useResponsibleDirectory("Tarefa");
  const responsibleDirectory = responsibleDirectoryQuery.data || [];
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  // O acesso foi validado pelo AuthProvider antes de montar a rota protegida.
  // Usar apenas snapshots do mesmo escopo reidratados apos essa validacao.
  const cached = (resource) => queryClient.getQueryData(operationalKey(resource));
  const [tarefas, setTarefas] = useState(() => cached("Tarefa") || []);
  const [clientes, setClientes] = useState(() => cached("Cliente") || []);
  const [ciclos, setCiclos] = useState(() => cached("CicloMensal") || []);
  const [contratos, setContratos] = useState(() => cached("Contrato") || []);
  const [projetos, setProjetos] = useState(() => cached("Projeto") || []);
  const [pecas, setPecas] = useState(() => cached("PecaConteudo") || []);
  const [roteiroGeracoes, setRoteiroGeracoes] = useState(() => cached("RoteiroGeracao") || []);
  const [agenda, setAgenda] = useState(() => cached("Agenda") || []);
  const [search, setSearch] = useState("");
  const [cycleFilter, setCycleFilter] = useState(() => searchParams.get("ciclo") || "todos");
  const [projectFilter, setProjectFilter] = useState(() => searchParams.get("projeto") || "todos");
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get("ciclo") || searchParams.get("projeto") ? "todos" : "abertas");
  const [responsavelFilter, setResponsavelFilter] = useState("todos");
  const [datePreset, setDatePreset] = useState("todos");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [groupOpenState, setGroupOpenState] = useState({});
  const [stageOpenState, setStageOpenState] = useState({});
  const [loading, setLoading] = useState(() => !Array.isArray(cached("Tarefa")));
  const [loadError, setLoadError] = useState("");
  const [partialLoadErrors, setPartialLoadErrors] = useState([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [referenceReady, setReferenceReady] = useState(false);
  const [resourceReadiness, setResourceReadiness] = useState({});
  const retryTimerRef = useRef(null);
  const productionRefreshTimerRef = useRef(null);
  const referenceReadyRef = useRef(false);
  const resourceReadinessRef = useRef({});
  const retryAttemptsRef = useRef(0);
  const loadVersionRef = useRef(0);
  const displayedCycleFilterRef = useRef(cycleFilter);
  const hasLoadedRef = useRef(Array.isArray(cached("Tarefa")));
  const deepLinkHandledRef = useRef("");
  const autoCompleteAttemptsRef = useRef(new Set());
  const [modal, setModal] = useState(null);
  const [manualStatus, setManualStatus] = useState(null);
  const [viewMode, setViewMode] = useState("tarefas");
  const [agendaModal, setAgendaModal] = useState(null);
  const [pendingTaskIds, setPendingTaskIds] = useState(() => new Set());
  const [quickSavingTaskIds, setQuickSavingTaskIds] = useState(() => new Set());
  const pendingTaskIdsRef = useRef(new Set());
  const autoCompletingTaskRef = useRef(false);
  const ensureDrive = useEnsureDriveStructureMutation();
  const pieceFilter = searchParams.get("peca") || "";
  const taskDeepLink = searchParams.get("tarefa") || "";
  const agendaDeepLink = searchParams.get("agenda") || "";
  const requestedView = searchParams.get("view") || "";

  const updateResourceReadiness = (patch) => {
    const next = { ...resourceReadinessRef.current, ...patch };
    resourceReadinessRef.current = next;
    setResourceReadiness(next);
  };

  // Duas fases: listar tarefas primeiro e buscar referencias depois.
  // A segunda fase nunca e requisito para MOSTRAR dados confirmados.
  const load = async ({ force = false, backgroundRetry = false } = {}) => {
    const started = performance.now();
    const version = ++loadVersionRef.current;
    const current = () => version === loadVersionRef.current;
    if (!backgroundRetry) retryAttemptsRef.current = 0;
    if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
    setReferenceReady(false);
    setDetailsLoading(true);
    if (!hasLoadedRef.current) setLoading(true);
    const essential = ["Tarefa", "Cliente", "CicloMensal"];
    const secondary = ["Projeto", "PecaConteudo", "RoteiroGeracao", "Agenda", "Contrato"];
    updateResourceReadiness(Object.fromEntries([...essential, ...secondary].map((resource) => [resource, false])));
    // Escopo exato para Tarefas: outros modulos continuam com seu cache completo.
    const cycleId = cycleFilter !== "todos" ? cycleFilter : "";
    const labels = { Cliente: "Clientes", CicloMensal: "Ciclos", Projeto: "Projetos", PecaConteudo: "Entregáveis", RoteiroGeracao: "Histórico de roteiros", Agenda: "Agenda", Contrato: "Contratos" };
    const fetchResource = (resource) => {
      const approvalResource = resource === "Tarefa" || resource === "RoteiroGeracao";
      const updatedAt = queryClient.getQueryState(operationalKey(resource, { cycleId }))?.dataUpdatedAt || 0;
      const approvalStale = approvalResource && updatedAt > 0 && Date.now() - updatedAt >= 30_000;
      return readOperationalResource(queryClient, resource, { force: force || approvalStale, cycleId });
    };
    try {
      const first = await Promise.allSettled(essential.map(fetchResource));
      if (!current()) return;
      updateResourceReadiness(Object.fromEntries(essential.map((resource, index) => [resource, first[index].status === "fulfilled"])));
      const errors = essential.filter((_, index) => first[index].status === "rejected").map((item) => labels[item]).filter(Boolean);
      setClientes((rows) => rowsAfterRead(rows, first[1]));
      setCiclos((rows) => rowsAfterRead(rows, first[2]));
      if (first[0].status !== "fulfilled") throw first[0].reason;
      recordPerformanceMetric({ kind: "screen", operation: "tarefas.primeiros_dados", elapsedMs: performance.now() - started });
      setTarefas((rows) => rowsAfterRead(rows, first[0], pendingTaskIdsRef.current));
      hasLoadedRef.current = true;
      setLoading(false);
      setLoadError("");
      setPartialLoadErrors(errors);
      // No maximo dois lotes de leitura, nunca um request para cada tarefa.
      const later = await Promise.allSettled(secondary.map(fetchResource));
      if (!current()) return;
      updateResourceReadiness(Object.fromEntries(secondary.map((resource, index) => [resource, later[index].status === "fulfilled"])));
      setProjetos((rows) => rowsAfterRead(rows, later[0]));
      setPecas((rows) => rowsAfterRead(rows, later[1]));
      setRoteiroGeracoes((rows) => rowsAfterRead(rows, later[2]));
      setAgenda((rows) => rowsAfterRead(rows, later[3]));
      setContratos((rows) => rowsAfterRead(rows, later[4]));
      const laterErrors = secondary.filter((_, index) => later[index].status === "rejected").map((item) => labels[item]);
      setPartialLoadErrors([...errors, ...laterErrors]);
      // Cache serve para leitura; conclusao automatica exige todas as
      // referencias confirmadas, sem interpretar erro como lista vazia.
      setReferenceReady(errors.length === 0 && laterErrors.length === 0);
      recordPerformanceMetric({ kind: "screen", operation: "tarefas.referencias", elapsedMs: performance.now() - started,
        failed: errors.length > 0 || laterErrors.length > 0 });
    } catch (error) {
      if (!current()) return;
      const status = Number(error?.status ?? error?.response?.status ?? 0);
      recordPerformanceMetric({ kind: "screen", operation: "tarefas.primeiros_dados", elapsedMs: performance.now() - started,
        status, failed: true });
      const transient = status === 0 || status === 408 || status === 429 || status >= 500;
      setLoadError(error?.message || "Não foi possível confirmar as tarefas agora.");
      if ([401, 403].includes(status)) {
        hasLoadedRef.current = false;
        setTarefas([]);
        setAgenda([]);
      }
      // Redundancia tardia contra 429; nunca criar rajadas de reconsultas.
      if (!hasLoadedRef.current && transient && retryAttemptsRef.current < 1) {
        retryAttemptsRef.current += 1;
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          if (document.visibilityState === "visible" && navigator.onLine !== false) {
            void load({ backgroundRetry: true });
          }
        }, 15_000);
      }
    } finally {
      if (current()) {
        setLoading(false);
        setDetailsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (displayedCycleFilterRef.current !== cycleFilter) {
      // Evitar que resultados do ciclo anterior aparecam como se fossem do
      // proximo. Um snapshot especifico ou global so e reutilizado na chave
      // certa e enquanto o novo escopo e confirmado pelo servidor.
      displayedCycleFilterRef.current = cycleFilter;
      const cycleId = cycleFilter !== "todos" ? cycleFilter : "";
      const snapshot = queryClient.getQueryData(operationalKey("Tarefa", { cycleId }));
      if (Array.isArray(snapshot)) setTarefas(snapshot);
      else {
        setTarefas([]);
        setLoading(true);
      }
    }
    void load();
    return () => {
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
      loadVersionRef.current += 1;
    };
  }, [cycleFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { referenceReadyRef.current = referenceReady; }, [referenceReady]);

  useEffect(() => {
    // Notificacoes locais so ocorrem apos respostas confirmadas do servidor.
    // Um status salvo em outro modulo atualiza uma linha existente sem GET.
    const unsubscribe = subscribeOperationalChanges((event) => {
      if (event.kind === "confirmed" && event.record?.id) {
        const setters = {
          Tarefa: setTarefas, CicloMensal: setCiclos, PecaConteudo: setPecas,
          Agenda: setAgenda, RoteiroGeracao: setRoteiroGeracoes, Contrato: setContratos,
        };
        const setter = setters[event.resource];
        if (!setter) return;
        if (event.resource === "Tarefa" && pendingTaskIdsRef.current.has(String(event.record.id))) return;
        setter((rows) => rows.some((row) => String(row.id) === String(event.record.id))
          ? rows.filter((row) => String(row.id) !== String(event.record.id)
            || (event.record.deleted !== true && event.record.arquivado !== true
              && (event.resource === "CicloMensal" || cycleFilter === "todos"
                || !["Tarefa", "PecaConteudo", "Agenda", "RoteiroGeracao"].includes(event.resource)
                || String(event.record.ciclo_mensal_id || row.ciclo_mensal_id) === String(cycleFilter))))
            .map((row) => String(row.id) === String(event.record.id) ? { ...row, ...event.record } : row)
          : rows);
        return;
      }
      if (event.kind !== "production_sync" || document.visibilityState === "hidden") return;
      const cycleId = cycleFilter !== "todos" ? cycleFilter : "";
      if (cycleId && event.cycleIds?.length && !event.cycleIds.includes(cycleId)) return;
      if (productionRefreshTimerRef.current) clearTimeout(productionRefreshTimerRef.current);
      // Juntar recalculos consecutivos e confirmar apenas tres dependencias.
      productionRefreshTimerRef.current = setTimeout(() => {
        productionRefreshTimerRef.current = null;
        if (document.visibilityState === "hidden" || navigator.onLine === false || !referenceReadyRef.current) return;
        const version = loadVersionRef.current;
        referenceReadyRef.current = false;
        setReferenceReady(false);
        updateResourceReadiness({ CicloMensal: false, PecaConteudo: false, Agenda: false });
        void Promise.allSettled([
          readOperationalResource(queryClient, "CicloMensal", { force: true }),
          readOperationalResource(queryClient, "PecaConteudo", { force: true, cycleId }),
          readOperationalResource(queryClient, "Agenda", { force: true, cycleId }),
        ]).then(([cycleResult, pieceResult, agendaResult]) => {
          if (version !== loadVersionRef.current) {
            // Outro salvamento ocorreu durante a confirmação: validar tudo de novo
            // antes de autorizar conclusão automática com dados possivelmente velhos.
            void load();
            return;
          }
          setCiclos((rows) => rowsAfterRead(rows, cycleResult));
          setPecas((rows) => rowsAfterRead(rows, pieceResult));
          setAgenda((rows) => rowsAfterRead(rows, agendaResult));
          const results = [cycleResult, pieceResult, agendaResult];
          updateResourceReadiness({
            CicloMensal: cycleResult.status === "fulfilled",
            PecaConteudo: pieceResult.status === "fulfilled",
            Agenda: agendaResult.status === "fulfilled",
          });
          const ready = results.every((result) => result.status === "fulfilled");
          setPartialLoadErrors(results.flatMap((result, i) => result.status === "rejected"
            ? [["Ciclos", "Entregáveis", "Agenda"][i]] : []));
          referenceReadyRef.current = ready;
          setReferenceReady(ready);
        });
      }, 800);
    });
    return () => {
      unsubscribe();
      if (productionRefreshTimerRef.current) clearTimeout(productionRefreshTimerRef.current);
    };
  }, [cycleFilter, queryClient]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Retomar writes confirmados apenas ao entrar, nao ao trocar filtros.
    const resumeTimer = window.setTimeout(() => { void resumePendingProductionTaskSync(); }, 2000);
    return () => window.clearTimeout(resumeTimer);
  }, []);

  // Ao retornar do WhatsApp/da tela bloqueada, ler o estado real do servidor.
  // Nao repetir automaticamente uma mutacao cujo resultado ainda e incerto.
  useEffect(() => {
    let lastApprovalRefresh = Date.now();
    let wasBackgrounded = document.visibilityState === "hidden";
    const refreshWhenBack = () => {
      if (document.visibilityState !== "visible") {
        wasBackgrounded = true;
        return;
      }
      if (navigator.onLine === false) return;
      // Aprovação externa exige leitura real das tarefas e dos roteiros.
      if (!wasBackgrounded && Date.now() - lastApprovalRefresh < 30_000) return;
      wasBackgrounded = false;
      lastApprovalRefresh = Date.now();
      const cycleId = cycleFilter !== "todos" ? cycleFilter : "";
      const state = queryClient.getQueryState(operationalKey("Tarefa", { cycleId }));
      if (!state?.dataUpdatedAt || state.isInvalidated
          || Date.now() - state.dataUpdatedAt >= OPERATIONAL_STALE_MS) {
        void load();
      } else {
        const refreshVersion = loadVersionRef.current;
        updateResourceReadiness({ Tarefa: false, RoteiroGeracao: false });
        void Promise.allSettled(["Tarefa", "RoteiroGeracao"].map((resource) =>
          readOperationalResource(queryClient, resource, { force: true, cycleId }))).then(([tasksResult, scriptsResult]) => {
          if (loadVersionRef.current !== refreshVersion) return;
          updateResourceReadiness({
            Tarefa: tasksResult.status === "fulfilled",
            RoteiroGeracao: scriptsResult.status === "fulfilled",
          });
          setTarefas((current) => rowsAfterRead(current, tasksResult, pendingTaskIdsRef.current));
          setRoteiroGeracoes((current) => rowsAfterRead(current, scriptsResult));
        });
      }
      void resumePendingProductionTaskSync();
    };
    window.addEventListener("online", refreshWhenBack);
    window.addEventListener("focus", refreshWhenBack);
    document.addEventListener("visibilitychange", refreshWhenBack);
    window.addEventListener("pageshow", refreshWhenBack);
    return () => {
      window.removeEventListener("online", refreshWhenBack);
      window.removeEventListener("focus", refreshWhenBack);
      document.removeEventListener("visibilitychange", refreshWhenBack);
      window.removeEventListener("pageshow", refreshWhenBack);
    };
  }, [cycleFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (loading) return;
    const deepLink = `${taskDeepLink || ""}:${agendaDeepLink || ""}:${requestedView || ""}`;
    if (deepLinkHandledRef.current === deepLink) return;
    if (requestedView === "agenda" || agendaDeepLink) setViewMode("agenda");
    if (taskDeepLink) {
      const task = tarefas.find((item) => String(item.id) === String(taskDeepLink));
      if (task) { setModal(task); deepLinkHandledRef.current = deepLink; }
    }
    if (agendaDeepLink) {
      const event = agenda.find((item) => String(item.id) === String(agendaDeepLink));
      if (event) {
        setAgendaModal({ event, task: tarefas.find((item) => String(item.id) === String(event.tarefa_id || "")) || null });
        deepLinkHandledRef.current = deepLink;
      }
    }
  }, [loading, requestedView, taskDeepLink, agendaDeepLink, tarefas, agenda]);

  useEffect(() => {
    if (loading || !referenceReady || loadError || partialLoadErrors.length || autoCompletingTaskRef.current) return;
    const candidate = [...tarefas]
      .filter((task) => task?.arquivado !== true && task?.status_manual_ativo !== true
        && !["concluida", "cancelada"].includes(String(task?.status || ""))
        && !pendingTaskIdsRef.current.has(String(task.id))
        && !autoCompleteAttemptsRef.current.has(`${task.id}:${task.updated_date || ""}:${task.status || ""}`)
        && isAutoCompletableOperationalTask(task))
      .sort((left, right) => Number(left?.ordem || 0) - Number(right?.ordem || 0))
      .find((task) => {
        const cycle = ciclos.find((item) => item.id === task.ciclo_mensal_id);
        if (!cycle || getTaskBlockers(task, tarefas).length > 0) return false;
        if (task.tipo === "briefing" && String(cycle.briefing_mensal || "").trim().length < 20) return false;
        return getTaskCompletionRequirements({ task, tasks: tarefas, agenda, pieces: pecas, generations: roteiroGeracoes, cycle }).ready;
      });
    if (!candidate) return;

    autoCompletingTaskRef.current = true;
    autoCompleteAttemptsRef.current.add(`${candidate.id}:${candidate.updated_date || ""}:${candidate.status || ""}`);
    pendingTaskIdsRef.current.add(String(candidate.id));
    setPendingTaskIds(new Set(pendingTaskIdsRef.current));
    void concluirTarefa(candidate.id)
      .then(unwrapCommandResult)
      .then((saved) => {
        loadVersionRef.current += 1;
        setTarefas((current) => current.map((item) => item.id === saved.id ? { ...item, ...saved } : item));
        void load();
      })
      .catch((error) => {
        console.warn("[Tarefas] conclusão automática pendente", error?.message || error);
      })
      .finally(() => {
        autoCompletingTaskRef.current = false;
        pendingTaskIdsRef.current.delete(String(candidate.id));
        setPendingTaskIds(new Set(pendingTaskIdsRef.current));
      });
  }, [loading, referenceReady, loadError, partialLoadErrors, tarefas, agenda, pecas, ciclos]); // eslint-disable-line react-hooks/exhaustive-deps

  const getCliente = (id) => clientes.find((item) => item.id === id);
  const getCiclo = (id) => ciclos.find((item) => item.id === id);
  const getContrato = (id) => contratos.find((item) => item.id === id);
  const getProjeto = (id) => projetos.find((item) => item.id === id);
  const getPeca = (id) => pecas.find((item) => item.id === id);

  const prepareRoteiroNavigation = () => {
    // Leituras confirmadas ja estao no cache compartilhado da sessao.
    // Nunca publicar dados otimistas locais antes da confirmacao do servidor.
  };

  const ensureTaskDrive = async (tarefa) => {
    const ciclo = getCiclo(tarefa.ciclo_mensal_id);
    const projeto = getProjeto(tarefa.projeto_id);
    const clienteId = tarefa.cliente_id || ciclo?.cliente_id || projeto?.cliente_id;
    if (!clienteId || (!ciclo?.id && !projeto?.id)) return;
    await ensureDrive.mutateAsync({ clienteId, ...(ciclo?.id ? { cicloId: ciclo.id, mesReferencia: ciclo.mes_referencia } : { projetoId: projeto.id }) });
    void load();
  };

  const responsaveis = useMemo(() => [...new Map(tarefas.flatMap((task) => (
    taskResponsibleKeys(task).map((key) => [
      key,
      {
        value: key,
        label: key.startsWith("legacy:")
          ? key.slice(7)
          : responsibleDirectory.find((profile) => profile.id === key)?.nome || key,
      },
    ])
  ))).values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")), [tarefas, responsibleDirectory]);

  const cycleById = useMemo(() => new Map(ciclos.map((cycle) => [cycle.id, cycle])), [ciclos]);
  const projectById = useMemo(() => new Map(projetos.map((project) => [project.id, project])), [projetos]);
  const activeDatePreset = cycleFilter !== "todos" || projectFilter !== "todos" ? "todos" : datePreset;
  const filterToday = localDateKey();
  const taskProgressFor = useMemo(() => {
    const results = new Map();
    return (task) => {
      if (!results.has(task)) results.set(task, taskProgressState(task, {
        pending: pendingTaskIds.has(String(task.id)),
        referencesReady: () => areTaskCompletionReferencesReady(task, resourceReadiness),
        hasEvidence: () => getTaskCompletionRequirements({ task, tasks: tarefas, agenda, pieces: pecas, generations: roteiroGeracoes, cycle: cycleById.get(task.ciclo_mensal_id) }).ready,
      }));
      return results.get(task);
    };
  }, [pendingTaskIds, resourceReadiness, tarefas, agenda, pecas, roteiroGeracoes, cycleById]);

  const filtered = useMemo(() => tarefas.filter((tarefa) => {
    const responsibleNames = taskResponsibleNames(tarefa, responsibleDirectory);
    const matchSearch = !search || [tarefa.titulo, tarefa.produto, ...responsibleNames].filter(Boolean).some((value) => value.toLowerCase().includes(search.toLowerCase()));
    const matchCycle = cycleFilter === "todos" || tarefa.ciclo_mensal_id === cycleFilter;
    const matchProject = projectFilter === "todos" || tarefa.projeto_id === projectFilter;
    const effectiveStatus = getEffectiveTaskStatus(tarefa, tarefas);
    const progressState = taskProgressFor(tarefa);
    const matchStatus = statusFilter === "todos"
      || (statusFilter === "abertas" ? !["completed", "excluded"].includes(progressState)
        : statusFilter === "concluidas" ? progressState === "completed"
          : effectiveStatus === statusFilter);
    const matchResponsavel = responsavelFilter === "todos" || taskResponsibleKeys(tarefa).includes(responsavelFilter);
    const matchPiece = !pieceFilter || tarefa.peca_conteudo_id === pieceFilter;
    const matchDates = recordMatchesDateRange(tarefa, activeDatePreset, {
      kind: "task", from: dateFrom, to: dateTo, today: filterToday,
      cycle: cycleById.get(tarefa.ciclo_mensal_id),
      project: projectById.get(tarefa.projeto_id),
    });
    return matchSearch && matchCycle && matchProject && matchStatus && matchResponsavel && matchPiece && matchDates;
  }), [tarefas, search, cycleFilter, projectFilter, statusFilter, responsavelFilter, pieceFilter,
    responsibleDirectory, activeDatePreset, dateFrom, dateTo, filterToday, cycleById, projectById, taskProgressFor]);

  const pieceById = useMemo(() => new Map(pecas.map((piece) => [String(piece.id), piece])), [pecas]);

  const groupedTasks = useMemo(() => {
    const groups = new Map();
    for (const tarefa of filtered) {
      const ciclo = ciclos.find((item) => item.id === tarefa.ciclo_mensal_id);
      const projeto = projetos.find((item) => item.id === tarefa.projeto_id);
      const cliente = clientes.find((item) => item.id === (tarefa.cliente_id || ciclo?.cliente_id || projeto?.cliente_id));
      const key = ciclo?.id ? `cycle:${ciclo.id}` : projeto?.id ? `project:${projeto.id}` : `other:${cliente?.id || "sem-contexto"}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          kind: ciclo ? "cycle" : projeto ? "project" : "other",
          ciclo,
          projeto,
          cliente,
          tasks: [],
        });
      }
      groups.get(key).tasks.push(tarefa);
    }
    return [...groups.values()].map((group) => {
      group.tasks.sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0) || String(a.prazo || "9999-12-31").localeCompare(String(b.prazo || "9999-12-31")));
      const stageMap = new Map();
      for (const task of group.tasks) {
        const macro = macroStageForTask(task);
        if (!stageMap.has(macro.key)) stageMap.set(macro.key, { ...macro, tasks: [] });
        stageMap.get(macro.key).tasks.push(task);
      }
      const stages = [...stageMap.values()].map((stage) => {
        const typeLabels = [...new Set(stage.tasks.map((task) => {
          const piece = pieceById.get(String(task.peca_conteudo_id || ""));
          return piece?.id ? pieceTypeMeta(piece).label : "";
        }).filter(Boolean))];
        return {
          ...stage,
          progress: summarizeTaskProgress(stage.tasks, taskProgressFor),
          typeLabels,
        };
      }).sort((a, b) => a.ordem - b.ordem);
      const allGroupTasks = tarefas.filter((item) => group.ciclo?.id
        ? item.ciclo_mensal_id === group.ciclo.id
        : group.projeto?.id
          ? item.projeto_id === group.projeto.id
          : (item.cliente_id || "") === (group.cliente?.id || "") && !item.ciclo_mensal_id && !item.projeto_id);
      const progress = summarizeTaskProgress(allGroupTasks, taskProgressFor);
      const nextStage = stages.find((stage) => stage.tasks.some((task) =>
        taskProgressFor(task) === "open" && getEffectiveTaskStatus(task, tarefas) !== "bloqueada"));
      const overdue = allGroupTasks.filter((item) => ["open", "needs-review"].includes(taskProgressFor(item)) && item.prazo && new Date(`${item.prazo}T23:59:59`) < new Date()).length;
      const responsibleIds = group.ciclo && Array.isArray(group.ciclo.responsaveis_ids) && group.ciclo.responsaveis_ids.length
        ? group.ciclo.responsaveis_ids
        : group.ciclo?.responsavel_id ? [group.ciclo.responsavel_id] : [];
      const responsibleNames = responsibleIds.length
        ? responsibleIds.map((id) => responsibleDirectory.find((profile) => profile.id === id)?.nome || id)
        : [...new Set(group.tasks.map((task) => responsibleIdentity(task, responsibleDirectory).name).filter(Boolean))];
      return {
        ...group,
        progress,
        nextStage,
        overdue,
        responsibleNames,
        dueDate: group.ciclo?.prazo_do_mes || group.projeto?.prazo || allGroupTasks.map((item) => item.prazo).filter(Boolean).sort().at(-1) || "",
        stages,
      };
    });
  }, [filtered, tarefas, ciclos, projetos, clientes, responsibleDirectory, pieceById, taskProgressFor]);

  const stats = useMemo(() => {
    const progress = summarizeTaskProgress(tarefas, taskProgressFor);
    return {
      total: progress.total,
      concluidas: progress.completed,
      atrasadas: tarefas.filter((item) => ["open", "needs-review"].includes(taskProgressFor(item)) && item.prazo && new Date(`${item.prazo}T23:59:59`) < new Date()).length,
      pendentes: progress.total - progress.completed,
    };
  }, [tarefas, taskProgressFor]);

  const changeTaskStatus = async (tarefa, nextStatus, manual = false) => {
    const taskId = String(tarefa.id);
    const currentStatus = String(tarefa.status || "pendente");
    if (!canPerform("update", "Tarefa") || tarefa.arquivado === true || pendingTaskIdsRef.current.has(taskId) || (currentStatus === nextStatus && (!manual || tarefa.status_manual_ativo === true))) return;
    if (!manual && nextStatus === "concluida" && !areTaskCompletionReferencesReady(tarefa, resourceReadinessRef.current)) {
      setManualStatus({ task: tarefa, status: nextStatus });
      return;
    }

    const blockers = getTaskBlockers(tarefa, tarefas);
    const cycle = getCiclo(tarefa.ciclo_mensal_id);
    const completion = getTaskCompletionRequirements({ task: tarefa, tasks: tarefas, agenda, pieces: pecas, generations: roteiroGeracoes, cycle });
    if (!manual && nextStatus === "concluida" && (blockers.length > 0 || !completion.ready)) {
      setManualStatus({ task: tarefa, status: nextStatus, missing: completion.missing });
      return;
    }

    const previousTask = { ...tarefa };
    // Edicao e producao de projeto possuem handoffs de entregaveis:
    // conservam o comando completo para não perder efeitos secundarios.
    const isQuickStart = !manual && canQuickStartTask(tarefa, nextStatus);
    const quickPatch = isQuickStart ? inProgressTaskPatch(tarefa) : null;
    const optimisticPatch = {
      status: nextStatus,
      concluida: nextStatus === "concluida",
      status_manual_ativo: manual,
      ...(quickPatch || {}),
      ...(nextStatus === "concluida"
        ? { data_conclusao: new Date().toISOString().slice(0, 10) }
        : currentStatus === "concluida" ? { data_conclusao: "" } : {}),
    };

    // Bloqueia ações repetidas e reflete a troca diretamente na linha.
    loadVersionRef.current += 1;
    pendingTaskIdsRef.current.add(taskId);
    setPendingTaskIds(new Set(pendingTaskIdsRef.current));
    if (isQuickStart) setQuickSavingTaskIds((current) => new Set([...current, taskId]));
    setTarefas((current) => current.map((item) => String(item.id) === taskId ? { ...item, ...optimisticPatch } : item));

    try {
      // Confirme a gravação da tarefa primeiro; o recálculo não deve reter o clique.
      const options = { deferProductionSync: true };
      // Pendência -> andamento é uma única mutation autorizada, sem GET
      // prévio no Safari. As demais transições preservam as validações normais.
      const result = isQuickStart
        ? null
        : manual
          ? await alterarStatusTarefaManualmente(tarefa.id, nextStatus, options)
          : nextStatus === "concluida"
          ? await concluirTarefa(tarefa.id, options)
          : currentStatus === "concluida" && nextStatus === "pendente"
            ? await reabrirTarefa(tarefa.id, options)
            : await atualizarTarefa(tarefa.id, { status: nextStatus }, options);
      const updated = isQuickStart
        ? await startTaskFast(tarefa, { now: new Date(quickPatch.data_inicio) })
        : unwrapCommandResult(result);
      const quickDelivery = isQuickStart ? getAuthorizedDeliveryGeneration(updated) : null;
      for (const warning of [...(result?.meta?.warnings || []), ...(quickDelivery?.warnings || [])]) toast.warning(warning);
      loadVersionRef.current += 1;
      if (nextStatus === "pendente") autoCompleteAttemptsRef.current.add(`${updated.id}:${updated.updated_date || ""}:${updated.status || ""}`);
      setTarefas((current) => current.map((item) => String(item.id) === taskId ? { ...item, ...updated } : item));
      // A alteração principal já foi persistida. Atualizações derivadas são
      // assíncronas e não devem voltar o status para trás se falharem.
      if (tarefa.ciclo_mensal_id) {
        void productionStateService.recalculateFromTask(taskId, { reason: "task_status_updated" })
          .catch(() => toast.warning("Status salvo; o recálculo automático está pendente."));
      }
      if (result?.meta?.pieces_created || quickDelivery?.pieces_created) void load({ force: true });
    } catch (error) {
      // No Safari a chamada pode perder a resposta apos o commit. Consultar
      // a tarefa antes de informar falha ou desfazer uma alteracao ja salva.
      const verification = mayHaveCommittedTaskWrite(error)
        ? await confirmTaskWrite(taskId, { status: nextStatus, ...(manual ? { status_manual_ativo: true } : {}) }, (id) => authorizedDataService.getRecord("Tarefa", id))
        : { status: "not_confirmed", task: null };
      if (verification.status === "confirmed") {
        loadVersionRef.current += 1;
        setTarefas((current) => current.map((item) => String(item.id) === taskId
          ? { ...item, ...verification.task } : item));
        toast.success("Status confirmado no servidor após a reconexão.");
        void load();
      } else {
        setTarefas((current) => current.map((item) => String(item.id) === taskId ? { ...item, ...previousTask } : item));
        if (verification.status === "unavailable") {
          toast.warning("Conexão interrompida. Não foi possível confirmar a alteração; confira ao retornar.");
        } else {
          toast.error(error?.message || "Não foi possível alterar a tarefa.");
        }
      }
    } finally {
      pendingTaskIdsRef.current.delete(taskId);
      setPendingTaskIds(new Set(pendingTaskIdsRef.current));
      if (isQuickStart) setQuickSavingTaskIds((current) => {
        const next = new Set(current);
        next.delete(taskId);
        return next;
      });
    }
  };

  const creatingFromProject = appParams.nativeSession === true && viewMode === "tarefas" &&
    cycleFilter === "todos" && projectFilter !== "todos";
  const projectCreationReady = !switchingWorkspace && resourceReadiness.Projeto && resourceReadiness.Cliente;
  const projectCreationContext = creatingFromProject && projectCreationReady
    ? taskProjectCreationContext(projectFilter, empresaId, projetos, clientes) : null;
  const canCreateTask = canPerform("create", "Tarefa");

  if (loadError && !hasLoadedRef.current) return <LoadingIssueNotice message={loadError} loading={loading} onRetry={() => void load()} />;
  if (loading && !hasLoadedRef.current) return <div className="os-page" role="status"><h1 className="text-2xl font-black">Tarefas</h1><p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando tarefas confirmadas...</p></div>;

  return (
    <div className="os-page">
      {loadError && <LoadingIssueNotice message={loadError + " Os últimos dados confirmados foram mantidos."} loading={loading} onRetry={() => void load()} />}
      {partialLoadErrors.length > 0 && <LoadingIssueNotice message={`As tarefas carregaram, mas estes dados estão indisponíveis: ${partialLoadErrors.join(", ")}.`} loading={loading} onRetry={() => void load()} />}
      {detailsLoading && !loadError && <p role="status" className="mb-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Tarefas disponíveis. Sincronizando dados complementares em segundo plano...</p>}
      {!detailsLoading && !referenceReady && !loadError && partialLoadErrors.length === 0 && <p role="status" className="mb-3 text-xs text-muted-foreground">Validando as dependências do ciclo. As tarefas continuam visíveis; conclusões aguardam confirmação.</p>}
      {creatingFromProject && canCreateTask && !projectCreationContext && !detailsLoading && (
        <p role="status" className="mb-3 text-xs text-muted-foreground">Não foi possível confirmar um projeto ativo e seu cliente nesta empresa. Limpe o filtro para continuar.</p>
      )}
      <ListToolbar title="Tarefas" search={search} onSearchChange={viewMode === "tarefas" ? setSearch : undefined} searchLabel="Buscar tarefas por titulo, produto ou responsavel"
        actions={<>{canCreateTask ? <button aria-label="Nova tarefa" title="Nova tarefa"
          disabled={creatingFromProject && !projectCreationContext}
          onClick={() => {
            if (creatingFromProject && !projectCreationContext) return;
            setModal({ initialProject: projectCreationContext });
          }} className="disabled:opacity-50 os-mobile-compact-action flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm">
          <Plus className="w-4 h-4" /> Nova
        </button> : null}</>}
        controls={viewMode === "tarefas" ? (<FilterDisclosure
          activeCount={(cycleFilter !== "todos" ? 1 : 0) + (projectFilter !== "todos" ? 1 : 0) + (statusFilter !== "abertas" ? 1 : 0) + (responsavelFilter !== "todos" ? 1 : 0) + (pieceFilter ? 1 : 0) + (datePreset !== "todos" ? 1 : 0)}
          onClear={() => {
            setCycleFilter("todos");
            setProjectFilter("todos");
            setStatusFilter("abertas");
            setResponsavelFilter("todos");
            setDatePreset("todos");
            setDateFrom("");
            setDateTo("");
            const next = new URLSearchParams(searchParams);
            next.delete("ciclo");
            next.delete("projeto");
            next.delete("peca");
            setSearchParams(next, { replace: true });
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <select aria-label="Período das tarefas" value={activeDatePreset}
              disabled={cycleFilter !== "todos" || projectFilter !== "todos"}
              onChange={(event) => {
                const value = event.target.value;
                setDatePreset(value);
                if (value === "custom" && (!dateFrom || !dateTo)) {
                  setDateFrom(daysBefore(filterToday, 29));
                  setDateTo(filterToday);
                }
              }}
              className="bg-card border border-border rounded-xl px-4 py-2.5 text-foreground text-sm w-full disabled:opacity-50">
              <option value="todos">Todo o histórico</option>
              <option value="7d">Últimos 7 dias</option>
              <option value="15d">Últimos 15 dias</option>
              <option value="30d">Últimos 30 dias</option>
              <option value="custom">Período personalizado</option>
            </select>
            <select value={projectFilter} onChange={(event) => {
              const value = event.target.value;
              setProjectFilter(value);
              if (value !== "todos") {
                setCycleFilter("todos");
                setStatusFilter("todos");
              }
            }} className="bg-card border border-border rounded-xl px-4 py-2.5 text-foreground text-sm w-full">
              <option value="todos">Projetos</option>
              {projetos.map((projeto) => <option key={projeto.id} value={projeto.id}>{projeto.nome_projeto}</option>)}
            </select>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="bg-card border border-border rounded-xl px-4 py-2.5 text-foreground text-sm w-full">
              <option value="abertas">Abertas</option>
              <option value="pendente">Pendentes</option>
              <option value="em_andamento">Andamento</option>
              <option value="bloqueada">Bloqueadas</option>
              <option value="concluidas">Concluídas</option>
              <option value="cancelada">Canceladas</option>
              <option value="todos">Status</option>
            </select>
            <select value={responsavelFilter} onChange={(event) => setResponsavelFilter(event.target.value)} className="bg-card border border-border rounded-xl px-4 py-2.5 text-foreground text-sm w-full">
              <option value="todos">Equipe</option>
              <option value="">Sem dono</option>
              {responsaveis.map((owner) => <option key={owner.value} value={owner.value}>{owner.label}</option>)}
            </select>
          </div>
          {activeDatePreset === "custom" ? (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-muted-foreground">De
                <input aria-label="Início do período das tarefas" type="date" value={dateFrom} max={dateTo || undefined}
                  onChange={(event) => setDateFrom(event.target.value)}
                  className="w-full rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground" />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">Até
                <input aria-label="Fim do período das tarefas" type="date" min={dateFrom || undefined} value={dateTo}
                  onChange={(event) => setDateTo(event.target.value)}
                  className="w-full rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground" />
              </label>
            </div>
          ) : null}
          {cycleFilter !== "todos" || projectFilter !== "todos" ? (
            <p className="mt-2 text-xs font-semibold text-next-cyan">
              Contexto específico aberto pelo link. Limpe os filtros para consultar as tarefas por datas.
            </p>
          ) : null}
          {pieceFilter ? <p className="mt-2 text-xs font-semibold text-next-cyan">Filtro de entregável ativo.</p> : null}
        </FilterDisclosure>) : null}
      />

      <div className="mb-4 flex w-fit rounded-lg border border-border bg-card p-1">
        <button type="button" onClick={() => setViewMode("tarefas")} className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-[11px] font-semibold ${viewMode === "tarefas" ? "bg-next-pink text-white" : "text-muted-foreground hover:text-foreground"}`}><CheckSquare className="h-4 w-4" /> Lista</button>
        <button type="button" onClick={() => setViewMode("agenda")} className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-[11px] font-semibold ${viewMode === "agenda" ? "bg-next-cyan text-black" : "text-muted-foreground hover:text-foreground"}`}><CalendarDays className="h-4 w-4" /> Agenda</button>
      </div>

      {viewMode === "tarefas" ? <>
      <MetricGrid className="sm:grid-cols-4" items={[
          { label: "Total", value: stats.total },
          { label: "Concluídas", value: stats.concluidas },
          { label: "Atrasadas", value: stats.atrasadas },
          { label: "Pendentes", value: stats.pendentes },
        ]} />



      {loading && tarefas.length === 0 ? (
        <div className="flex items-center justify-center h-48"><div className="w-8 h-8 border-4 border-border border-t-next-pink rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-10 text-center text-muted-foreground">Nenhuma tarefa encontrada.</div>
      ) : (
        <div className="space-y-4">
          {groupedTasks.map((group) => {
            const open = groupOpenState[group.key] ?? (cycleFilter !== "todos" || projectFilter !== "todos");
            const { completed, total, percent: progress, checking, needsReview } = group.progress;
            const clientName = clientDisplayName(group.cliente, "Sem cliente");
            const contextTitle = group.ciclo
              ? compactCycleLabel(group.ciclo, getContrato(group.ciclo.contrato_id))
              : group.projeto?.nome_projeto || "Sem contexto operacional";
            const contextLabel = group.kind === "cycle" ? "Ciclo" : group.kind === "project" ? "Projeto" : "Grupo";
            return (
              <section key={group.key} className="os-task-group overflow-hidden rounded-2xl border border-border bg-card">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setGroupOpenState((current) => ({ ...current, [group.key]: !open }))}
                  className="os-task-group-header flex w-full items-start justify-between gap-4 px-4 py-4 text-left transition hover:bg-foreground/[0.02] sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {open ? <ChevronDown className="h-4 w-4 shrink-0 text-next-pink" /> : <ChevronRight className="h-4 w-4 shrink-0 text-next-pink" />}
                      <span className="rounded-full border border-next-pink/20 bg-next-pink/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-next-pink">{contextLabel}</span>
                      <h2 className="min-w-0 truncate text-base font-bold text-foreground">{clientName}</h2>
                    </div>
                    <p className="mt-1 pl-6 text-sm text-muted-foreground">{contextTitle}</p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-6 text-xs text-muted-foreground">
                      <span>{total ? `${completed}/${total} concluídas` : "Sem tarefas ativas"}</span>
                      {checking > 0 ? <span>Conferindo {checking}</span> : null}
                      {needsReview > 0 ? <span className="font-semibold text-foreground">{needsReview} a revisar</span> : null}
                      {group.overdue > 0 ? <span className="font-semibold text-red-400">{group.overdue} atrasada(s)</span> : <span>0 atrasadas</span>}
                      {group.dueDate ? <span>Prazo: {formatDateBR(group.dueDate)}</span> : null}
                      {group.responsibleNames.length ? <span>Equipe: {group.responsibleNames.join(", ")}</span> : null}
                    </div>
                    {group.nextStage ? <p className="mt-2 pl-6 text-xs font-semibold text-foreground">Próxima etapa disponível: {group.nextStage.titulo}</p> : null}
                    <div className="mt-3 ml-6 h-1.5 overflow-hidden rounded-full bg-foreground/10">
                      <div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan transition-all" style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-black text-foreground">{total ? `${progress}%` : "—"}</span>
                </button>

                {open ? (
                  <div className="border-t border-border">
                    {group.stages.flatMap((stage) => {
                      const stageStateKey = `${group.key}:${stage.key}`;
                      const stageOpen = stageOpenState[stageStateKey] ?? (stage.key === group.nextStage?.key);
                      const stageDone = stage.progress.total > 0 && stage.progress.completed === stage.progress.total;
                      return [
                      <button
                        type="button"
                        key={`stage:${stage.key}`}
                        data-task-stage={stage.key}
                        aria-expanded={stageOpen}
                        onClick={() => setStageOpenState((current) => ({ ...current, [stageStateKey]: !stageOpen }))}
                        className="flex w-full items-center justify-between gap-3 border-b border-border bg-foreground/[0.025] px-4 py-3.5 text-left transition hover:bg-foreground/[0.04] sm:px-5"
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          {stageOpen ? <ChevronDown className="h-4 w-4 shrink-0 text-next-pink" /> : <ChevronRight className="h-4 w-4 shrink-0 text-next-pink" />}
                          <span className="shrink-0 rounded-md bg-next-pink/10 px-2 py-1 text-[10px] font-black text-next-pink">{stage.ordem || "•"}</span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-bold text-foreground">{stage.titulo}</div>
                            {stage.typeLabels.length ? <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{stage.typeLabels.join(" · ")}</div> : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className={`text-[11px] font-bold ${stageDone ? "text-green-400" : "text-muted-foreground"}`}>{stage.progress.total ? `${stage.progress.completed}/${stage.progress.total}` : "—"}</span>
                          {stageDone ? <CheckSquare className="h-4 w-4 text-green-400" /> : null}
                        </div>
                      </button>,
                      ...(stageOpen ? stage.tasks.map((tarefa) => {
                      const ciclo = getCiclo(tarefa.ciclo_mensal_id);
                      const projeto = getProjeto(tarefa.projeto_id);
                      const cliente = getCliente(tarefa.cliente_id || ciclo?.cliente_id || projeto?.cliente_id);
                      const peca = getPeca(tarefa.peca_conteudo_id);
                      const driveFolder = resolveDriveFolderForTask(tarefa, ciclo || {}, peca || {}, projeto || {});
                      const driveShortcuts = getTaskDriveShortcuts(tarefa, ciclo || {}, cliente || {}, peca || {}, projeto || {});
                      const productionScript = getLatestProductionScriptLink(roteiroGeracoes, ciclo?.id || "");
                      const showProductionScript = Boolean(productionScript?.url)
                        && ["gravacao", "edicao"].includes(String(tarefa.tipo || ""))
                        && !isSchedulingTask(tarefa);
                      const effectiveStatus = getEffectiveTaskStatus(tarefa, tarefas);
                      const priorityMeta = PRIORITY_META[String(tarefa.prioridade || "normal")] || PRIORITY_META.normal;
                      const responsibleNames = taskResponsibleNames(tarefa, responsibleDirectory);
                      const blockers = getTaskBlockers(tarefa, tarefas);
                      const completion = getTaskCompletionRequirements({ task: tarefa, tasks: tarefas, agenda, pieces: pecas, generations: roteiroGeracoes, cycle: ciclo });
                      const progressState = taskProgressFor(tarefa);
                      const completed = progressState === "completed";
                      const taskBusy = pendingTaskIds.has(String(tarefa.id));
                      const dependencyBusy = (Array.isArray(tarefa.dependencias) ? tarefa.dependencias : []).some((id) => pendingTaskIds.has(String(id)));
                      const atrasada = ["open", "needs-review"].includes(progressState) && tarefa.prazo && new Date(`${tarefa.prazo}T23:59:59`) < new Date();
                      const showDrive = taskDriveIsUseful(tarefa) && Boolean(ciclo?.id || projeto?.id);
                      const driveActionUrl = driveShortcuts[0]?.url || driveFolder.url || "";
                      const schedulingEvents = taskSupportsAgenda(tarefa) ? taskAgendaEvents(tarefa, agenda) : [];
                      const schedulingEvent = schedulingEvents[0] || null;
                      const taskClientName = clientDisplayName(cliente, "Sem cliente");
                      const contrato = getContrato(ciclo?.contrato_id);
                      const taskContextTitle = ciclo
                        ? compactCycleLabel(ciclo, contrato)
                        : projeto?.nome_projeto || "";
                      const statusLabel = progressState === "checking" ? "Conferindo"
                        : progressState === "needs-review" ? "Conclusão a revisar"
                          : completed && tarefa.status_manual_ativo === true ? "Concluída manualmente"
                            : TASK_STATUS_LABELS[effectiveStatus] || String(effectiveStatus || "pendente").replaceAll("_", " ");
                      const statusClassName = ["checking", "needs-review"].includes(progressState)
                        ? STATUS_C.pendente
                        : STATUS_C[effectiveStatus] || "border-border bg-secondary text-muted-foreground";
                      const canEditTask = canPerform("update", "Tarefa");
                      const briefingWhatsAppUrl = isBriefingContactTask(tarefa) ? whatsappHref(cliente?.telefone_whatsapp, monthlyBriefingMessage(cliente, ciclo, contrato)) : "";
                      const recordingWhatsAppUrl = taskSupportsAgenda(tarefa) && tarefa.tipo === "gravacao"
                        ? whatsappHref(cliente?.telefone_whatsapp, recordingSchedulingMessage(cliente, ciclo, schedulingEvent, contrato))
                        : "";
                      const hasTaskMenu = canEditTask || Boolean(
                        briefingWhatsAppUrl
                        || isRoteiroTask(tarefa)
                        || recordingWhatsAppUrl
                        || taskSupportsAgenda(tarefa)
                        || (showDrive && driveActionUrl)
                        || showProductionScript
                      );
                      return (
                        <div
                          key={tarefa.id}
                          data-task-progress={progressState}
                          className={`os-task-row px-4 py-4 border-b border-border last:border-0 hover:bg-foreground/[0.02] transition-colors ${atrasada ? "os-task-row--late border-l-2 border-l-red-400" : ""}`}
                          onClick={() => setModal(tarefa)}
                          style={{ cursor: "pointer" }}
                        >
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/40" aria-hidden="true">
                              {progressState === "checking" && !quickSavingTaskIds.has(String(tarefa.id))
                                ? <Loader2 className="h-4 w-4 animate-spin text-next-pink" />
                                : completed
                                  ? <CheckSquare className="h-4 w-4 text-green-400" />
                                  : progressState === "needs-review" || blockers.length > 0 || dependencyBusy
                                    ? <AlertTriangle className="h-4 w-4 text-orange-400/70" />
                                    : <Square className="h-4 w-4 text-foreground/35" />}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <p className={`min-w-0 text-sm font-semibold leading-5 ${completed ? "text-muted-foreground" : "text-foreground"}`}>{tarefa.ordem ? `${tarefa.ordem}. ` : ""}{tarefa.titulo}</p>
                                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClassName}`}>{statusLabel}</span>
                                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${priorityMeta.className}`}>{priorityMeta.label}</span>
                                {peca?.id ? <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${pieceTypeMeta(peca).className}`}>{pieceTypeMeta(peca).label}</span> : null}
                              </div>

                              {peca?.id ? <p className="mt-1 truncate text-xs text-muted-foreground"><span className="font-semibold text-foreground/70">Tema:</span> {pieceTaskContext(peca)}</p> : null}

                              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] leading-4 text-muted-foreground">
                                {taskClientName ? <span><span className="font-semibold text-foreground/65">Cliente:</span> {taskClientName}</span> : null}
                                {taskContextTitle ? <span><span className="font-semibold text-foreground/65">{ciclo ? "Ciclo:" : "Projeto:"}</span> {taskContextTitle}</span> : null}
                                {responsibleNames.length ? <span><span className="font-semibold text-foreground/65">Responsáveis:</span> {responsibleNames.join(", ")}</span> : null}
                                {tarefa.prazo ? <span className={atrasada ? "font-semibold text-red-400" : ""}><span className="font-semibold text-foreground/65">Prazo:</span> {formatDateBR(tarefa.prazo)}</span> : null}
                              </div>

                              <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                                {effectiveStatus === "pendente" && canEditTask ? (
                                  <button
                                    type="button"
                                    disabled={taskBusy || dependencyBusy}
                                    onClick={() => void changeTaskStatus(tarefa, "em_andamento")}
                                    className="inline-flex h-9 min-w-[7.5rem] flex-1 items-center justify-center gap-1.5 rounded-xl bg-next-cyan px-3 text-xs font-black text-slate-950 transition hover:brightness-105 disabled:cursor-wait disabled:opacity-50 sm:flex-none"
                                  >
                                    {quickSavingTaskIds.has(String(tarefa.id)) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                                    {quickSavingTaskIds.has(String(tarefa.id)) ? "Iniciando..." : "Iniciar"}
                                  </button>
                                ) : null}

                                {effectiveStatus === "em_andamento" && canEditTask ? (
                                  <button
                                    type="button"
                                    disabled={taskBusy || dependencyBusy}
                                    onClick={() => void changeTaskStatus(tarefa, "concluida")}
                                    title={blockers.length > 0 || !completion.ready ? "A conclusão depende das etapas obrigatórias desta tarefa." : "Concluir tarefa"}
                                    className="inline-flex h-9 min-w-[7.5rem] flex-1 items-center justify-center gap-1.5 rounded-xl bg-green-500 px-3 text-xs font-black text-slate-950 transition hover:brightness-105 disabled:cursor-wait disabled:opacity-50 sm:flex-none"
                                  >
                                    {taskBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckSquare className="h-3.5 w-3.5" />}
                                    {taskBusy ? "Concluindo..." : "Concluir"}
                                  </button>
                                ) : null}

                                <button
                                  type="button"
                                  onClick={() => setModal(tarefa)}
                                  className={`inline-flex h-9 min-w-[7.5rem] flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition hover:bg-secondary sm:flex-none ${["pendente", "em_andamento"].includes(effectiveStatus) && canEditTask ? "" : "sm:min-w-[8.5rem]"}`}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  {completed ? "Ver tarefa" : "Abrir tarefa"}
                                </button>

                                {hasTaskMenu ? (
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <button
                                        type="button"
                                        aria-label={`Mais ações de ${tarefa.titulo}`}
                                        title="Mais ações"
                                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                                      >
                                        <MoreHorizontal className="h-4 w-4" />
                                      </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                      align="end"
                                      sideOffset={6}
                                      onClick={(event) => event.stopPropagation()}
                                      className="min-w-[13rem] border-border bg-card p-1.5 text-foreground"
                                    >
                                      {canEditTask ? TASK_STATUS_OPTIONS.filter((option) => option.value !== tarefa.status || (option.value === "concluida" && tarefa.status_manual_ativo !== true && progressState === "needs-review")).map((option) => (
                                        <DropdownMenuItem
                                          key={option.value}
                                          disabled={taskBusy || dependencyBusy}
                                          onSelect={() => setManualStatus({ task: tarefa, status: option.value })}
                                          className="rounded-lg px-2.5 py-2 text-xs"
                                        >
                                          {option.value === "concluida" ? "Concluir manualmente" : `Alterar para ${option.label}` }
                                        </DropdownMenuItem>
                                      )) : null}

                                      {briefingWhatsAppUrl ? (
                                        <DropdownMenuItem onSelect={() => window.open(briefingWhatsAppUrl, "_blank", "noopener,noreferrer")} className="rounded-lg px-2.5 py-2 text-xs">
                                          <MessageCircle className="mr-2 h-3.5 w-3.5 text-green-400" /> Enviar briefing no WhatsApp
                                        </DropdownMenuItem>
                                      ) : null}

                                      {isRoteiroTask(tarefa) ? (
                                        <DropdownMenuItem onSelect={() => { prepareRoteiroNavigation(); window.location.assign(roteiroWorkspaceHref(cliente, ciclo)); }} className="rounded-lg px-2.5 py-2 text-xs">
                                          <Sparkles className="mr-2 h-3.5 w-3.5 text-next-pink" /> Abrir Roteiros IA
                                        </DropdownMenuItem>
                                      ) : null}

                                      {recordingWhatsAppUrl ? (
                                        <DropdownMenuItem onSelect={() => window.open(recordingWhatsAppUrl, "_blank", "noopener,noreferrer")} className="rounded-lg px-2.5 py-2 text-xs">
                                          <MessageCircle className="mr-2 h-3.5 w-3.5 text-green-400" /> Conversar pelo WhatsApp
                                        </DropdownMenuItem>
                                      ) : null}

                                      {taskSupportsAgenda(tarefa) ? (
                                        <DropdownMenuItem onSelect={() => setAgendaModal({ task: tarefa, event: null })} className="rounded-lg px-2.5 py-2 text-xs">
                                          <CalendarDays className="mr-2 h-3.5 w-3.5 text-next-cyan" /> Agendar
                                        </DropdownMenuItem>
                                      ) : null}

                                      {schedulingEvents.map((agendaEvent) => (
                                        <DropdownMenuItem key={agendaEvent.id} onSelect={() => setAgendaModal({ task: tarefa, event: agendaEvent })} className="rounded-lg px-2.5 py-2 text-xs">
                                          <CalendarDays className="mr-2 h-3.5 w-3.5 text-next-cyan" /> Editar {agendaSummary(agendaEvent)}
                                        </DropdownMenuItem>
                                      ))}

                                      {showDrive && driveActionUrl ? (
                                        <DropdownMenuItem onSelect={() => window.open(driveActionUrl, "_blank", "noopener,noreferrer")} className="rounded-lg px-2.5 py-2 text-xs">
                                          <FolderOpen className="mr-2 h-3.5 w-3.5" /> {driveShortcuts[0]?.label || driveFolder.label || "Abrir arquivos"}
                                        </DropdownMenuItem>
                                      ) : null}

                                      {showProductionScript ? (
                                        <DropdownMenuItem onSelect={() => window.open(productionScript.url, "_blank", "noopener,noreferrer")} className="rounded-lg px-2.5 py-2 text-xs">
                                          <FileText className="mr-2 h-3.5 w-3.5" /> Abrir roteiro de produção
                                        </DropdownMenuItem>
                                      ) : null}
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                ) : null}

                                {quickSavingTaskIds.has(String(tarefa.id)) ? (
                                  <span role="status" className="text-[10px] text-muted-foreground">Salvando...</span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    }) : [])];
                    })}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}

      </> : <WeeklyTaskAgenda agenda={agenda} tarefas={tarefas} clientes={clientes} ciclos={ciclos} projetos={projetos} responsibleDirectory={responsibleDirectory} createLabel={manualAgenda ? "Novo compromisso interno" : undefined} onCreate={() => setAgendaModal({ task: null, event: null, internalOnly: Boolean(manualAgenda) })} onEdit={(event) => setAgendaModal({ event, task: tarefas.find((item) => item.id === event.tarefa_id) || null })} />}

      {agendaModal ? <AgendaTaskModal
        open
        task={agendaModal.task}
        event={agendaModal.event}
        internalOnly={agendaModal.internalOnly}
        manualAgenda={agendaModal.internalOnly && !switchingWorkspace ? manualAgenda : null}
        cliente={getCliente(agendaModal.task?.cliente_id || agendaModal.event?.cliente_id)}
        clientes={clientes}
        ciclos={ciclos}
        projetos={projetos}
        responsibleDirectory={responsibleDirectory}
        onClose={() => setAgendaModal(null)}
        onSaved={({ agenda: savedAgenda, task: linkedTask }) => {
          // Invalida respostas antigas: nunca deixe um load anterior
          // sobrescrever o evento recém-confirmado pelo servidor.
          loadVersionRef.current += 1;
          if (savedAgenda?.id) setAgenda((current) => {
            const existing = current.findIndex((item) => item.id === savedAgenda.id);
            if (existing < 0) return [...current, savedAgenda];
            return current.map((item) => item.id === savedAgenda.id ? { ...item, ...savedAgenda } : item);
          });
          // Agenda edits must not overwrite an existing task with the snapshot
          // captured when the modal opened. Only a newly created task is added.
          if (linkedTask?.id) setTarefas((current) => current.some((item) => item.id === linkedTask.id)
            ? current : [...current, linkedTask]);
          setLoading(false);
        }}
      /> : null}

      {manualStatus ? (
        <div role="dialog" aria-modal="true" aria-label="Alterar status manualmente" className="os-modal-overlay fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4">
          <div className="os-modal-panel w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl">
            <h2 className="text-lg font-black">Alterar status manualmente</h2>
            <p className="mt-2 text-sm text-muted-foreground">{manualStatus.task.titulo}</p>
            <label className="mt-4 block text-xs font-semibold">Novo status
              <select aria-label="Novo status manual" value={manualStatus.status} onChange={(event) => setManualStatus((current) => ({ ...current, status: event.target.value }))} className={formControlClassName + " mt-1"}>
                {TASK_STATUS_OPTIONS.map(({value,label}) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">O status será confirmado no histórico e no progresso da tarefa. Não serão criados arquivos, agendas, aprovações ou publicações por esta ação. A conclusão automática nesta lista fica suspensa até uma nova transição pelo fluxo normal.</p>
            {manualStatus.status === "concluida" && manualStatus.missing?.length ? <p className="mt-2 text-xs text-orange-400">{manualStatus.missing.join(" · ")}</p> : null}
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setManualStatus(null)} className="flex-1 rounded-xl border border-border bg-secondary px-3 py-3 text-sm font-semibold">Voltar</button>
              <button type="button" onClick={() => { const {task,status} = manualStatus; setManualStatus(null); void changeTaskStatus(task,status,true); }} className="flex-1 rounded-xl bg-next-cyan px-3 py-3 text-sm font-black text-slate-950">Confirmar status</button>
            </div>
          </div>
        </div>
      ) : null}

      {modal && (
        modal.id && !modal.__advanced && isOperationalCycleTask(modal) ? (
          <OperationalCycleTaskModal
            task={modal}
            cliente={getCliente(modal.cliente_id || getCiclo(modal.ciclo_mensal_id)?.cliente_id)}
            ciclo={getCiclo(modal.ciclo_mensal_id)}
            pecas={pecas}
            tarefas={tarefas}
            agenda={agenda}
            roteiroGeracoes={roteiroGeracoes}
            completionAllowed={areTaskCompletionReferencesReady(modal, resourceReadiness)}
            onManualStatus={canPerform("update", "Tarefa") && modal.arquivado !== true ? () => { setManualStatus({ task: modal, status: modal.status === "concluida" ? "pendente" : "concluida" }); setModal(null); } : undefined}
            ensureDrive={ensureDrive}
            onClose={() => setModal(null)}
            onSaved={load}
            onOpenAgenda={(payload) => setAgendaModal(payload)}
            onOpenAdvanced={() => setModal((current) => current ? { ...current, __advanced: true } : current)}
          />
        ) : (
          <TarefaModal
            tarefa={modal.id ? modal : null}
            initialProject={modal.initialProject}
            onManualStatus={modal.id && modal.arquivado !== true && canPerform("update", "Tarefa") ? () => { setManualStatus({ task: modal, status: modal.status === "concluida" ? "pendente" : "concluida" }); setModal(null); } : undefined}
            clientes={clientes}
            ciclos={ciclos}
            contratos={contratos}
            projetos={projetos}
            pecas={pecas}
            tarefas={tarefas}
            ensureDrive={ensureDrive}
            onClose={() => setModal(null)}
            onMutationStateChange={(id, pending) => {
              if (!id) return;
              if (pending) {
                loadVersionRef.current += 1;
                pendingTaskIdsRef.current.add(String(id));
              } else pendingTaskIdsRef.current.delete(String(id));
              setPendingTaskIds(new Set(pendingTaskIdsRef.current));
            }}
            onSave={(result) => {
              if (result?.task?.id) {
                loadVersionRef.current += 1;
                setTarefas((current) => current.some((item) => item.id === result.task.id)
                  ? current.map((item) => item.id === result.task.id ? { ...item, ...result.task } : item)
                  : [...current, result.task]);
                setLoading(false);
              } else {
                void load();
              }
            }}
            onFailure={() => setModal(modal)}
          />
        )
      )}
    </div>
  );
}

function TarefaModal({ tarefa, initialProject, clientes, ciclos, contratos, projetos, pecas, tarefas, ensureDrive, onClose, onSave, onFailure, onMutationStateChange, onManualStatus }) {
  const { canPerform, isAdmin, empresaId, user, accessProfile, switchingWorkspace } = useAuth();
  const canSave = canPerform(tarefa?.id ? "update" : "create", "Tarefa");
  const canArchive = canPerform("archive", "Tarefa");
  const [form, setForm] = useState(() => {
    if (tarefa) {
      return {
        ...tarefa,
        descricao: tarefa.descricao || "",
        orcamento: tarefa.orcamento ?? "",
        dependencias: tarefa.dependencias || [],
        responsaveis_ids: Array.isArray(tarefa.responsaveis_ids) && tarefa.responsaveis_ids.length ? tarefa.responsaveis_ids : [tarefa.responsavel_id].filter(Boolean),
      };
    }
    return {
      titulo: "",
      cliente_id: initialProject?.cliente_id || "",
      ciclo_mensal_id: "",
      projeto_id: initialProject?.projeto_id || "",
      status: "pendente",
      prioridade: "normal",
      concluida: false,
      tipo: "outro",
      responsavel_id: "",
      responsaveis_ids: [],
      descricao: "",
      orcamento: "",
      estimativa_horas: "",
      dependencias: [],
    };
  });
  const initialFormRef = useRef(form);
  const nativeIntentRef = useRef(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [briefingModalOpen, setBriefingModalOpen] = useState(false);
  const [revisarModalOpen, setRevisarModalOpen] = useState(false);
  const [autoDriveSyncAttempted, setAutoDriveSyncAttempted] = useState("");

  const selectedCycle = ciclos.find((item) => item.id === form.ciclo_mensal_id);
  const selectedProject = projetos.find((item) => item.id === form.projeto_id);
  const selectedPiece = pecas.find((item) => item.id === form.peca_conteudo_id);
  const selectedCliente = clientes.find((item) => item.id === (form.cliente_id || selectedCycle?.cliente_id || selectedProject?.cliente_id));
  const driveFolder = resolveDriveFolderForTask(form, selectedCycle || {}, selectedPiece || {}, selectedProject || {});
  const driveShortcuts = getTaskDriveShortcuts(form, selectedCycle || {}, selectedCliente || {}, selectedPiece || {}, selectedProject || {});
  const driveUploadTarget = resolveDriveUploadTarget(driveFolder.folderId, selectedCycle || {}, selectedCliente || {}, selectedProject || {});
  const structuralContextLocked = Boolean(form.id && (tarefa?.ciclo_mensal_id || tarefa?.projeto_id || tarefa?.peca_conteudo_id || tarefa?.template_tarefa_id));
  const contextLocked = structuralContextLocked || Boolean(initialProject);
  const verifiedProject = initialProject && !switchingWorkspace && initialProject.empresaId === empresaId
    ? taskProjectCreationContext(initialProject.projeto_id, empresaId, projetos, clientes) : null;
  const projectContextValid = !initialProject || Boolean(verifiedProject && !form.ciclo_mensal_id &&
    verifiedProject.projeto_id === form.projeto_id && verifiedProject.cliente_id === form.cliente_id &&
    verifiedProject.cliente_id === initialProject.cliente_id);
  const structuralOriginLabel = tarefa?.peca_conteudo_id
    ? "entregável"
    : tarefa?.ciclo_mensal_id
      ? "ciclo / período"
      : tarefa?.projeto_id
        ? "projeto One-Demand"
        : tarefa?.template_tarefa_id
          ? "modelo de tarefa"
          : "origem";

  const handleEnsureDrive = async () => {
    if (!selectedCliente?.id || (!selectedCycle?.id && !selectedProject?.id)) return;
    await ensureDrive.mutateAsync({
      clienteId: selectedCliente.id,
      ...(selectedCycle?.id ? { cicloId: selectedCycle.id, mesReferencia: selectedCycle.mes_referencia } : { projetoId: selectedProject.id }),
    });
    void onSave();
  };

  useEffect(() => {
    const contextId = selectedCycle?.id || selectedProject?.id;
    const syncKey = contextId && taskDriveIsUseful(form) && !driveFolder.url
      ? `${selectedCycle?.id ? "cycle" : "project"}:${contextId}:${form.tipo || ""}`
      : "";
    if (!syncKey || !selectedCliente?.id || autoDriveSyncAttempted === syncKey || ensureDrive.isPending) return;
    setAutoDriveSyncAttempted(syncKey);
    void handleEnsureDrive().catch((error) => {
      toast.error(error?.message || "Não foi possível sincronizar as pastas do Drive.");
    });
  }, [selectedCycle?.id, selectedProject?.id, selectedCliente?.id, driveFolder.url, form.tipo, form.titulo, autoDriveSyncAttempted, ensureDrive.isPending]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    if (savingRef.current || !projectContextValid) return;
    savingRef.current = true;
    setSaving(true);
    onMutationStateChange?.(form.id, true);
    let primarySavedTask = null;
    try {
      // Envia somente campos editáveis da Tarefa. O formulário de edição nasce de
      // um registro já carregado e pode conter metadados de leitura; reenviar o
      // objeto inteiro faz a camada autorizada rejeitar qualquer campo técnico.
      const lockedTask = structuralContextLocked ? tarefa : null;
      const contextClientId = selectedCycle?.cliente_id || selectedProject?.cliente_id || "";
      const payload = taskEditablePayload(form, lockedTask, contextClientId);
      // Alterar apenas responsável/status/prazo não deve regravar todo o
      // formulário, nem fechar a janela antes da confirmação do servidor.
      const changedFields = form.id
        ? changedTaskFields(initialFormRef.current, form, lockedTask, contextClientId)
        : payload;
      if (form.id && !Object.keys(changedFields).length) { onClose(); return; }
      const simplePatch = form.id && Object.keys(changedFields).length > 0
        && Object.keys(changedFields).every((field) =>
          ["responsavel", "responsavel_id", "responsaveis_ids", "status", "concluida", "prazo", "prioridade"].includes(field));
      // Send only dirty fields for every edit, not just the simple branch.
      const operationPayload = { ...(form.id ? changedFields : payload) };
      const native = appParams.nativeSession === true;
      // The native closed contract has no IA comment field. The ordinary
      // create form injects an unused blank default; don't drop explicit edits.
      if (native && !form.id && operationPayload.comentario_ia === "") delete operationPayload.comentario_ia;
      const intent = native ? nativeProjectTaskIntent(nativeIntentRef.current, {
        userId: user?.id, empresaId, profileId: accessProfile?.id, id: form.id,
        task: form.id ? tarefa : operationPayload, data: operationPayload,
      }) : null;
      nativeIntentRef.current = intent;
      const result = form.id
        ? await atualizarTarefa(form.id, operationPayload, {
            ...(simplePatch ? { deferProductionSync: true } : {}),
            ...(intent ? { nativeTaskCommand: intent.command } : {}),
          })
        : intent ? await criarTarefa(operationPayload, { nativeTaskCommand: intent.command }) : await criarTarefa(operationPayload);
      const savedTask = unwrapCommandResult(result);
      nativeIntentRef.current = null;
      primarySavedTask = savedTask;
      if (!form.id) setForm((current) => ({ ...current, id: savedTask.id }));
      onSave?.({ task: savedTask });
      for (const warning of result.meta?.warnings || []) toast.warning(warning);

      if (operationPayload.descricao !== undefined && selectedCycle?.id && isBriefingContactTask({ ...form, ...payload }) && String(payload.descricao || "").trim()) {
        await authorizedDataService.command("CicloMensal", "update", {
          id: selectedCycle.id,
          data: {
            briefing_mensal: payload.descricao,
            briefing_atualizado_em: new Date().toISOString(),
          },
        });
        if (savedTask?.id && savedTask.status !== "concluida") {
          try { onSave?.({ task: unwrapCommandResult(await concluirTarefa(savedTask.id)) }); }
          catch (error) { toast.warning(error?.message || "Briefing salvo, mas a tarefa não foi concluída automaticamente."); }
        }
      } else if ((operationPayload.descricao !== undefined || operationPayload.checklist !== undefined) && selectedCycle?.id && payload.tipo === "planejamento" && String(payload.descricao || payload.checklist || "").trim()) {
        await authorizedDataService.command("CicloMensal", "update", {
          id: selectedCycle.id,
          data: { pautas_mes: payload.descricao || payload.checklist },
        });
      }

      // Gravação confirmada. O recálculo secundário não bloqueia a edição.
      onClose();
      if (simplePatch) {
        if (selectedCycle?.id) {
          void productionStateService.recalculateFromTask(savedTask.id, { reason: "task_fields_updated" })
            .catch(() => toast.warning("Alteração salva; recálculo do ciclo pendente."));
        }
        onSave?.({ task: savedTask });
      } else {
        void onSave?.();
      }
    } catch (error) {
      if (primarySavedTask) {
        toast.warning("A tarefa foi salva, mas o briefing/planejamento não foi sincronizado. Tente novamente sem criar outra tarefa.");
      } else if (form.id && mayHaveCommittedTaskWrite(error)) {
        const lockedTask = structuralContextLocked ? tarefa : null;
        const contextClientId = selectedCycle?.cliente_id || selectedProject?.cliente_id || "";
        const changed = changedTaskFields(initialFormRef.current, form, lockedTask, contextClientId);
        const verification = await confirmTaskWrite(form.id, changed, (id) => authorizedDataService.getRecord("Tarefa", id));
        if (verification.status === "confirmed") {
          onSave?.({ task: verification.task });
          onClose();
          toast.success("Alteração confirmada no servidor após a reconexão.");
        } else if (verification.status === "unavailable") {
          toast.warning("Conexão interrompida. A alteração não foi confirmada; os campos foram mantidos para conferência.");
        } else {
          toast.error("O servidor não confirmou a alteração. Os campos foram mantidos para tentar novamente.");
        }
      } else {
        toast.error(error?.message || "Não foi possível salvar a tarefa. Os dados digitados foram mantidos.");
      }
    } finally {
      savingRef.current = false;
      onMutationStateChange?.(form.id, false);
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id || !window.confirm("Arquivar esta tarefa?")) return;
    try {
      onClose();
      const result = await arquivarTarefa(form.id);
      unwrapCommandResult(result);
      for (const warning of result.meta?.warnings || []) toast.warning(warning);
      void onSave();
    } catch (error) {
      toast.error(error?.message || "Não foi possível arquivar a tarefa.");
      onFailure?.();
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="os-modal-panel bg-card border border-border rounded-2xl p-6 w-full max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto" onClick={(event) => event.stopPropagation()}>
        <div className="os-modal-header flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-xl font-black text-foreground">{form.id ? "Editar tarefa" : "Nova tarefa"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Tarefa operacional de ciclo, projeto ou entregável</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar modal"><X className="w-5 h-5 text-foreground/40" /></button>
        </div>

        {structuralContextLocked ? (
          <div className="mb-5 rounded-xl border border-next-cyan/20 bg-next-cyan/5 px-4 py-3 text-sm">
            <p className="font-semibold text-next-cyan">Contexto estrutural bloqueado</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Esta tarefa pertence a um {structuralOriginLabel}. Os campos em cinza vêm do ciclo, projeto, entregável ou modelo e permanecem visíveis, mas não podem ser alterados aqui. Responsáveis, prazo, prioridade, status, descrição, dependências, checklist e arquivos continuam editáveis.
            </p>
          </div>
        ) : null}

        {/* IA contextual fica apenas em tarefas manuais. Nas etapas operacionais do ciclo,
            a ação principal já aparece no modal simplificado e não deve virar uma obrigação extra. */}
        {!isOperationalCycleTask(form) ? (
          <div className="mb-5">
            <div className="flex flex-wrap gap-2">
              {isBriefingContactTask(form) ? <button
                type="button"
                onClick={() => setBriefingModalOpen(true)}
                className="os-action-ai-soft flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors"
              >
                <Wand2 className="h-4 w-4" /> Organizar briefing e pautas com IA
              </button> : null}
              <button
                type="button"
                onClick={() => setRevisarModalOpen(true)}
                className="os-action-ai-soft flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors"
              >
                <Bot className="h-4 w-4" /> Revisar tarefa com IA
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Título *">
            <input readOnly={structuralContextLocked} value={form.titulo || ""} onChange={(event) => setForm((current) => ({ ...current, titulo: event.target.value }))} className={structuralContextLocked ? lockedInputClass : editableInputClass} />
          </Field>
          <Field label="Ciclo / período">
            <select disabled={contextLocked} value={form.ciclo_mensal_id || ""} onChange={(event) => {
              const cycle = ciclos.find((item) => item.id === event.target.value);
              setForm((current) => ({ ...current, ciclo_mensal_id: event.target.value, projeto_id: event.target.value ? "" : current.projeto_id, cliente_id: cycle?.cliente_id || current.cliente_id }));
            }} className={contextLocked ? lockedInputClass : editableInputClass}>
              <option value="">Sem ciclo</option>
              {ciclos.map((ciclo) => <option key={ciclo.id} value={ciclo.id}>{compactCycleLabel(ciclo, contratos.find((item) => item.id === ciclo.contrato_id))}</option>)}
            </select>
          </Field>
          <Field label="Projeto One-Demand">
            <select disabled={contextLocked} value={form.projeto_id || ""} onChange={(event) => {
              const project = projetos.find((item) => item.id === event.target.value);
              setForm((current) => ({ ...current, projeto_id: event.target.value, ciclo_mensal_id: event.target.value ? "" : current.ciclo_mensal_id, cliente_id: project?.cliente_id || current.cliente_id }));
            }} className={contextLocked ? lockedInputClass : editableInputClass}>
              <option value="">Sem projeto</option>
              {projetos.map((projeto) => <option key={projeto.id} value={projeto.id}>{projeto.nome_projeto}</option>)}
            </select>
          </Field>
          {form.peca_conteudo_id ? <Field label="Entregável vinculado">
            <input
              readOnly
              value={selectedPiece?.nome_peca || "Entregável vinculado"}
              className={lockedInputClass}
            />
          </Field> : null}
          <Field label="Cliente">
            <select disabled={contextLocked} value={form.cliente_id || ""} onChange={(event) => setForm((current) => ({ ...current, cliente_id: event.target.value }))} className={contextLocked ? lockedInputClass : editableInputClass}>
              <option value="">Selecionar...</option>
              {clientes.map((cliente) => <option key={cliente.id} value={cliente.id}>{clientDisplayName(cliente)}</option>)}
            </select>
          </Field>
          <Field label="Responsável operacional *">
            <ResponsibleUserSelect
              resource="Tarefa"
              value={form.tipo === "gravacao"
                ? (Array.isArray(form.responsaveis_ids) && form.responsaveis_ids.length ? form.responsaveis_ids : [form.responsavel_id].filter(Boolean))
                : (form.responsavel_id || "")}
              onChange={(value, profile) => {
                const responsibleIds = Array.isArray(value) ? value : [value].filter(Boolean);
                setForm((current) => ({
                  ...current,
                  responsaveis_ids: responsibleIds,
                  responsavel_id: responsibleIds[0] || "",
                  responsavel: responsibleIds.length === 1 ? (profile?.nome || current.responsavel || "") : current.responsavel,
                }));
              }}
              recommendedCategory={recommendedCategoryForTaskType(form.tipo)}
              required
              disabled={saving}
              label={form.tipo === "gravacao" ? "Responsáveis" : "Responsável"}
              multiple={form.tipo === "gravacao"}
            />
          </Field>
          <Field label="Tipo *">
            <select disabled={structuralContextLocked} value={form.tipo || "outro"} onChange={(event) => setForm((current) => ({ ...current, tipo: event.target.value }))} className={structuralContextLocked ? lockedInputClass : editableInputClass}>
              {["briefing", "planejamento", "roteiro", "gravacao", "material_fotografico", "edicao", "design", "trafego_pago", "programacao", "estrategia_marketing", "automacao_ia", "producao", "revisao", "aprovacao", "publicacao", "outro"].map((tipo) => <option key={tipo} value={tipo}>{tipo}</option>)}
            </select>
          </Field>
          <Field label="Produto">
            <input readOnly={structuralContextLocked} value={form.produto || ""} onChange={(event) => setForm((current) => ({ ...current, produto: event.target.value }))} className={structuralContextLocked ? lockedInputClass : editableInputClass} />
          </Field>
          <Field label="Ordem">
            <input readOnly={structuralContextLocked} type="number" value={form.ordem || 0} onChange={(event) => setForm((current) => ({ ...current, ordem: event.target.value }))} className={structuralContextLocked ? lockedInputClass : editableInputClass} />
          </Field>
          <Field label="Prazo *">
            <input type="date" value={form.prazo || ""} onChange={(event) => setForm((current) => ({ ...current, prazo: event.target.value }))} className={editableInputClass} />
          </Field>
          <Field label="Estimativa (horas)">
            <input type="number" min="0" step="0.25" value={form.estimativa_horas ?? ""} onChange={(event) => setForm((current) => ({ ...current, estimativa_horas: event.target.value }))} placeholder="Ex.: 2,5" className={editableInputClass} />
          </Field>
          <Field label="Prioridade *">
            <select value={form.prioridade || "normal"} onChange={(event) => setForm((current) => ({ ...current, prioridade: event.target.value }))} className={editableInputClass}>
              {["baixa", "normal", "alta", "urgente"].map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </Field>
          <Field label="Status *">
            <select value={form.status || "pendente"} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value, concluida: event.target.value === "concluida" }))} className={editableInputClass}>
              {TASK_STATUS_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
            {onManualStatus ? <button type="button" disabled={saving} onClick={() => { if (Object.keys(changedTaskFields(initialFormRef.current, form, structuralContextLocked ? tarefa : null, selectedCycle?.cliente_id || selectedProject?.cliente_id || "")).some((field) => field !== "status")) { toast.warning("Salve os outros campos antes de alterar somente o status."); return; } onManualStatus(); }} className="mt-2 text-xs font-bold text-next-cyan">Alterar somente o status manualmente</button> : null}
          </Field>
        </div>

        {/* Descrição e orçamento */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
          <Field label="Descrição">
            <textarea rows={3} value={form.descricao || ""} onChange={(event) => setForm((current) => ({ ...current, descricao: event.target.value }))} className={`${editableInputClass} resize-none`} />
          </Field>
          {isAdmin ? <Field label="Orçamento interno">
            <input type="number" value={form.orcamento || ""} onChange={(event) => setForm((current) => ({ ...current, orcamento: event.target.value }))} className={editableInputClass} />
          </Field> : null}
        </div>

        {/* Dependências de tarefas */}
        <div className="mt-3">
          <Field label="Dependências">
            <select multiple value={form.dependencias || []} onChange={(event) => {
              const selected = Array.from(event.target.selectedOptions).map((o) => o.value);
              setForm((current) => ({ ...current, dependencias: selected }));
            }} className={editableInputClass + " h-32"}>
              {tarefas && tarefas.filter((t) => (!form.id || t.id !== form.id)
                && (!form.ciclo_mensal_id || t.ciclo_mensal_id === form.ciclo_mensal_id)
                && (!form.projeto_id || t.projeto_id === form.projeto_id)).map((t) => (
                <option key={t.id} value={t.id}>{t.titulo}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">Selecione tarefas que devem ser concluídas antes desta.</p>
          </Field>
        </div>

        <div className="space-y-3 mt-3">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pastas de trabalho</p>
            <div className="grid gap-2 md:grid-cols-2">
              {driveShortcuts.length ? driveShortcuts.map((shortcut) => (
                <DriveFolderLink
                  key={shortcut.key}
                  url={shortcut.url}
                  label={shortcut.label}
                  loading={ensureDrive.isPending}
                  onCreate={!shortcut.url && selectedCliente?.id && (selectedCycle?.id || selectedProject?.id) ? () => void handleEnsureDrive() : undefined}
                  createLabel={(selectedCycle?.driveStructureStatus === "error" || selectedProject?.driveStructureStatus === "error") ? "Tentar novamente" : "Criar estrutura"}
                />
              )) : (
                <DriveFolderLink
                  url={driveFolder.url}
                  label={`Pasta da tarefa · ${driveFolder.label}`}
                  description="Destino calculado automaticamente pelo tipo da tarefa."
                  loading={ensureDrive.isPending}
                  onCreate={!driveFolder.url && selectedCliente?.id && (selectedCycle?.id || selectedProject?.id) ? () => void handleEnsureDrive() : undefined}
                  createLabel={(selectedCycle?.driveStructureStatus === "error" || selectedProject?.driveStructureStatus === "error") ? "Tentar novamente" : "Criar estrutura"}
                />
              )}
            </div>
            {form.id && canSave && driveUploadTarget ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-next-cyan/15 bg-next-cyan/[0.04] p-3">
                <DriveUploadButton
                  clienteId={selectedCliente?.id}
                  cicloId={selectedCycle?.id}
                  projetoId={selectedProject?.id}
                  tarefaId={form.id}
                  target={driveUploadTarget}
                  label={`Enviar arquivo para ${driveFolder.label || "o Drive"}`}
                  onUploaded={(result) => setForm((current) => ({ ...current, link_arquivo: result.webViewLink || current.link_arquivo }))}
                />
                <p className="text-xs text-muted-foreground">O envio usa a pasta calculada para esta tarefa e salva o vínculo do arquivo automaticamente.</p>
              </div>
            ) : null}
          </div>
          {String(form.template_key || "").startsWith("nextos-three-stage-v1:") ? (
            <NativeThreeStageChecklist task={form} onSaved={(saved) => { setForm((current) => ({ ...current, ...saved })); onSave?.({ task: saved }); }} />
          ) : (
            <Field label="Checklist"><textarea rows={3} value={form.checklist || ""} onChange={(event) => setForm((current) => ({ ...current, checklist: event.target.value }))} className={`${editableInputClass} resize-none`} /></Field>
          )}
          <Field label="Link / arquivo">
            <input value={form.link_arquivo || ""} onChange={(event) => setForm((current) => ({ ...current, link_arquivo: event.target.value }))} className={editableInputClass} />
          </Field>
        </div>

        {form.id ? <div className="mt-4"><TaskTimeTrackingPanel task={form} /></div> : (
          <p className="mt-4 rounded-xl border border-border bg-secondary/30 px-3 py-2 text-xs text-muted-foreground">Salve a tarefa primeiro para registrar horas reais.</p>
        )}

        {!projectContextValid ? <p role="alert" className="mt-3 text-xs text-red-400">O vínculo com o projeto mudou. Abra a tarefa novamente na empresa correta.</p> : null}
        <div className="os-modal-footer flex items-center justify-between gap-3 mt-6">
          <div>
            {form.id && canArchive ? <button onClick={handleDelete} className="text-sm text-red-400 hover:text-red-300 transition-colors">Arquivar tarefa</button> : null}
          </div>
          <div className="flex gap-3">
            <button onClick={onClose} className="bg-secondary border border-border text-foreground/60 px-4 py-2.5 rounded-xl text-sm">Cancelar</button>
            {canSave ? <button onClick={handleSave} disabled={saving || !projectContextValid || !form.titulo || (!form.ciclo_mensal_id && !form.projeto_id) || !form.tipo || !form.status || !form.prioridade || !form.prazo || !form.responsavel_id} className="bg-next-pink text-white font-semibold px-4 py-2.5 rounded-xl text-sm disabled:opacity-50">
              {saving ? "Salvando..." : "Salvar tarefa"}
            </button> : null}
          </div>
        </div>

        <OrganizarBriefingIAModal
          open={briefingModalOpen}
          mode={isBriefingContactTask(form) ? "monthly" : "generic"}
          cliente={selectedCliente}
          ciclo={selectedCycle}
          initialText={form.descricao || ""}
          onClose={() => setBriefingModalOpen(false)}
          onSave={({ briefingFormatado, tarefasSugeridas, checklist, prazo }) => {
            setForm((current) => ({
              ...current,
              descricao: briefingFormatado || current.descricao,
              checklist: checklist || tarefasSugeridas || current.checklist,
              prazo: prazo || current.prazo,
            }));
          }}
        />

        <RevisarTarefaIAModal
          open={revisarModalOpen}
          onClose={() => setRevisarModalOpen(false)}
          tarefa={form}
          onSave={({ descricaoMelhorada, checklist, prioridade }) => {
            setForm((current) => ({
              ...current,
              descricao: descricaoMelhorada || current.descricao,
              checklist: checklist || current.checklist,
              prioridade: prioridade || current.prioridade,
            }));
          }}
        />
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-muted-foreground text-xs uppercase tracking-widest block mb-1">{label}</span>
      {children}
    </label>
  );
}

const editableInputClass = `${formControlClassName} border-border bg-background hover:border-next-pink/30 dark:border-white/20 dark:bg-[#0a0a0a] dark:hover:border-white/30 focus:ring-1 focus:ring-next-pink/20`;
const lockedInputClass = "w-full cursor-not-allowed rounded-xl border border-border bg-secondary/40 px-4 py-2.5 text-sm text-muted-foreground outline-none dark:border-white/[0.06] dark:bg-white/[0.035] dark:text-white/40";