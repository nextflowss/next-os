import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Bell, CalendarClock, Check, CheckCircle2, ChevronDown, Download, ExternalLink, Eye, EyeOff, FileCheck2, FileText, Home, Loader2, LockKeyhole, LogOut, MapPin, MessageSquareText, MoreHorizontal, ShieldCheck, Video, WalletCards, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { formatDateBR } from "@/lib/date-format";
import { NEXT_OS_WORDMARK } from "@/lib/next-os-brand-assets";
import { CycleClientFileGallery } from "@/features/client/CycleClientFileGallery";
import { ClientPortalInstallTip } from "@/features/client/ClientPortalInstallTip";
import { configureAppInstallManifest } from "@/lib/portal-pwa";
import { downloadPdfHtmlDirect, previewPdfHtml } from "@/services/pdf/pdfDownload";
import { contractDocumentWithAcceptanceToHtml } from "@/features/os/contratos/contractPdfTemplate";

function humanMonth(value) {
  const [year, month] = String(value || "").split("-");
  if (!year || !month) return value || "";
  const date = new Date(Number(year), Number(month) - 1, 1);
  const monthName = date.toLocaleDateString("pt-BR", { month: "long" });
  return `${monthName} ${year}`;
}

function cyclePeriodLabel(value, dueDate = "") {
  const [year, month] = String(value || "").split("-").map(Number);
  if (!year || !month) return value || "";
  const due = /^(\d{4})-(\d{2})/.exec(String(dueDate || ""));
  if (!due) return humanMonth(value);
  const dueYear = Number(due[1]);
  const dueMonth = Number(due[2]);
  if (dueYear === year && dueMonth === month) return humanMonth(value);
  const abbreviations = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  if (dueYear === year) return `${abbreviations[month - 1]}/${abbreviations[dueMonth - 1]} ${year}`;
  return `${abbreviations[month - 1]} ${year}/${abbreviations[dueMonth - 1]} ${dueYear}`;
}

function historyMonth(value, dueDate = "") {
  return cyclePeriodLabel(value, dueDate);
}

function formatCurrency(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value || 0));
}

function competencyLabel(value) {
  return humanMonth(value || "").replace(/^./, (letter) => letter.toUpperCase());
}

function PortalFinanceEntry({ item }) {
  const paid = item.statusKey === "pago";
  const partiallyPaid = Number(item.settledAmount || 0) > 0 && !paid;
  const overdue = !paid && (item.statusKey === "atrasado"
    || (item.dueDate && item.dueDate < new Date().toISOString().slice(0, 10)));
  return (
    <div className="flex items-start justify-between gap-3 border-t border-border/70 px-3.5 py-3 sm:px-4">
      <div className="min-w-0 flex-1">
        <p className="text-base font-black tabular-nums text-foreground">{formatCurrency(paid ? item.amount : item.openBalance)}</p>
        {partiallyPaid ? <p className="mt-0.5 text-[11px] text-muted-foreground">De {formatCurrency(item.amount)} · pago {formatCurrency(item.settledAmount)}</p> : null}
        <p className="mt-1 text-xs text-muted-foreground">{paid && item.paidDate ? `Pago em ${formatDateBR(item.paidDate)}` : `Vencimento ${formatDateBR(item.dueDate)}`}</p>
      </div>
      <span className={`mt-0.5 shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${paid
        ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
        : overdue ? "border-red-400/25 bg-red-400/10 text-red-300"
          : partiallyPaid ? "border-cyan-400/25 bg-cyan-400/10 text-cyan-300"
            : "border-amber-400/25 bg-amber-400/10 text-amber-300"}`}>
        {paid ? "Pago" : overdue ? "Vencido" : partiallyPaid ? "Parcial" : "A vencer"}
      </span>
    </div>
  );
}

function formatBrazilDocument(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 11) {
    return { label: "CPF", value: digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") };
  }
  if (digits.length === 14) {
    return { label: "CNPJ", value: digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") };
  }
  return { label: "CNPJ/CPF", value: String(value || "").trim() };
}

function RecordingNotice({ item, onClose }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 10_000);
    return () => window.clearTimeout(timer);
  }, [item?.id, onClose]);

  return (
    <div role="status" className="flex items-start gap-3 rounded-2xl border border-next-cyan/25 bg-next-cyan/[0.07] p-3.5 sm:p-4">
      <Video className="mt-0.5 h-5 w-5 shrink-0 text-next-cyan" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-black">Gravação agendada</p>
        <p className="mt-1 text-xs text-muted-foreground">{formatDateBR(item.date)}{item.startTime ? ` às ${item.startTime}` : ""}{item.location ? ` · ${item.location}` : ""}</p>
      </div>
      <button type="button" onClick={onClose} aria-label="Fechar aviso de gravação" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground"><X className="h-4 w-4" /></button>
    </div>
  );
}

function compactScheduleTitle(item, clientName = "") {
  const title = String(item?.title || "").trim();
  if (!title) return "";
  const normalized = title.toLocaleLowerCase("pt-BR");
  const client = String(clientName || "").trim().toLocaleLowerCase("pt-BR");
  if (/^grava[cç][aã]o\s*[·\-:]\s*cliente$/i.test(title)) return "";
  if (["gravação", "publicação", "reunião", "visita", "agendamento"].includes(normalized)) return "";
  if (client && normalized === client) return "";
  return title;
}

function scriptApprovalMeta(status) {
  if (status === "aprovado") return { label: "Aprovado", className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" };
  if (status === "ajuste_solicitado") return { label: "Ajuste solicitado", className: "border-amber-400/25 bg-amber-400/10 text-amber-200" };
  return { label: "Aguardando aprovação", className: "border-next-cyan/25 bg-next-cyan/10 text-next-cyan" };
}

const PORTAL_APPROVAL_QUEUE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function portalApprovalQueueKey(token) {
  return `nextos:portal-pending-approvals:${String(token || "")}`;
}

function readPendingPortalApprovals(token) {
  if (typeof window === "undefined" || !token) return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(portalApprovalQueueKey(token)) || "[]");
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter((item) => item?.operation && item?.targetId && item?.cycleId && now - Number(item.createdAt || 0) < PORTAL_APPROVAL_QUEUE_MAX_AGE_MS);
  } catch {
    return [];
  }
}

function writePendingPortalApprovals(token, items) {
  if (typeof window === "undefined" || !token) return;
  try {
    if (items.length) window.localStorage.setItem(portalApprovalQueueKey(token), JSON.stringify(items));
    else window.localStorage.removeItem(portalApprovalQueueKey(token));
  } catch {
    // O Portal continua funcional mesmo se o navegador bloquear armazenamento local.
  }
}

function rememberPendingPortalApproval(token, item) {
  const current = readPendingPortalApprovals(token);
  const next = current.filter((entry) => !(entry.operation === item.operation && entry.targetId === item.targetId && entry.cycleId === item.cycleId));
  next.push({ ...item, createdAt: Date.now() });
  writePendingPortalApprovals(token, next);
}

function clearPendingPortalApproval(token, item) {
  const next = readPendingPortalApprovals(token).filter((entry) => !(entry.operation === item.operation && entry.targetId === item.targetId && entry.cycleId === item.cycleId));
  writePendingPortalApprovals(token, next);
}

function isLikelyNetworkInterruption(error) {
  const message = String(error?.message || error || "").toLowerCase();
  return typeof navigator !== "undefined" && navigator.onLine === false
    || /network|failed to fetch|fetch failed|abort|offline|conex/.test(message);
}

function portalRelativeDate(value) {
  const parsed = Date.parse(String(value || ""));
  if (!Number.isFinite(parsed)) return "";
  const minutes = Math.floor(Math.max(0, Date.now() - parsed) / 60000);
  if (minutes < 1) return "Agora";
  if (minutes < 60) return `Há ${minutes}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Há ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `Há ${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `Há ${months}m`;
  return `Há ${Math.floor(months / 12)}a`;
}

export default function CycleClientView({ tokenOverride = "", sessionOverride = "", globalMode = false, initialCycleId = "", onPortalLogout = null }) {
  const { token: routeToken } = useParams();
  const token = tokenOverride || routeToken || "";
  const queryClient = useQueryClient();
  const [financeVisible, setFinanceVisible] = useState(false);
  const [contractVisible, setContractVisible] = useState(false);
  const [tasksVisible, setTasksVisible] = useState(false);
  const [scriptsVisible, setScriptsVisible] = useState(false);
  const [agendaVisible, setAgendaVisible] = useState(false);
  const [selectedCycleId, setSelectedCycleId] = useState(initialCycleId || "");
  const sessionKey = `nextos:portal-session:${token || ""}`;
  const [portalSession, setPortalSession] = useState(() => sessionOverride || (token ? sessionStorage.getItem(`nextos:portal-session:${token}`) || "" : ""));
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinLoading, setPinLoading] = useState(false);
  const [debtNoticeVisible, setDebtNoticeVisible] = useState(true);
  const [recordingNoticeVisible, setRecordingNoticeVisible] = useState(true);
  const [scriptBusyId, setScriptBusyId] = useState("");
  const [scriptFeedbackId, setScriptFeedbackId] = useState("");
  const [scriptFeedbackText, setScriptFeedbackText] = useState("");
  const [scriptActionError, setScriptActionError] = useState("");
  const [scriptErrorId, setScriptErrorId] = useState("");
  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [contractSignerName, setContractSignerName] = useState("");
  const [contractPin, setContractPin] = useState("");
  const [contractConfirmed, setContractConfirmed] = useState(false);
  const [contractAccepting, setContractAccepting] = useState(false);
  const [contractPdfBusy, setContractPdfBusy] = useState("");
  const [contractActionError, setContractActionError] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [portalLogoFailed, setPortalLogoFailed] = useState(false);
  const replayingApprovalsRef = useRef(false);

  useEffect(() => { configureAppInstallManifest(globalMode ? "/portal" : window.location.pathname); }, [token, globalMode]);

  useEffect(() => {
    if (sessionOverride && sessionOverride !== portalSession) setPortalSession(sessionOverride);
  }, [sessionOverride, portalSession]);

  useEffect(() => {
    if (initialCycleId) setSelectedCycleId(initialCycleId);
  }, [initialCycleId]);

  useEffect(() => {
    const previousTitle = document.title;
    return () => { document.title = previousTitle; };
  }, []);

  const portalQueryKey = ["cycle-client-view", token, portalSession, selectedCycleId];

  const query = useQuery({
    queryKey: portalQueryKey,
    enabled: Boolean(token && portalSession),
    queryFn: async () => unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", { operation: "public_view", token, session: portalSession, ...(selectedCycleId ? { cycleId: selectedCycleId } : {}) })),
    staleTime: 15_000,
    retry: 1,
  });

  useEffect(() => {
    setPortalLogoFailed(false);
  }, [query.data?.company?.logoUrl]);

  const filesQuery = useQuery({
    queryKey: ["cycle-client-files", token, portalSession, query.data?.cycle?.id || selectedCycleId],
    enabled: Boolean(token && portalSession && query.data?.cycle),
    queryFn: async () => unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", { operation: "public_files", token, session: portalSession, cycleId: query.data?.cycle?.id || selectedCycleId })),
    staleTime: 15_000,
    retry: 1,
  });

  const contractQuery = useQuery({
    queryKey: ["cycle-client-contract", token, portalSession, query.data?.contract?.documentId || ""],
    enabled: Boolean(token && portalSession && query.data?.contract?.available && query.data?.cycle?.archived !== true),
    queryFn: async () => unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", { operation: "public_contract_document", token, session: portalSession, cycleId: query.data?.cycle?.id || selectedCycleId })),
    staleTime: 15_000,
    retry: 1,
  });

  const notificationsQueryKey = ["cycle-client-notifications", token, portalSession, query.data?.cycle?.id || selectedCycleId];

  const notificationsQuery = useQuery({
    queryKey: notificationsQueryKey,
    enabled: Boolean(token && portalSession && query.data?.cycle),
    queryFn: async () => unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", {
      operation: "portal_notifications",
      token,
      session: portalSession,
      cycleId: query.data?.cycle?.id || selectedCycleId,
    })),
    staleTime: 15_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });

  useEffect(() => {
    const cycleId = query.data?.cycle?.id;
    if (!cycleId) return;

    const cycleScripts = Array.isArray(query.data?.scripts?.items) ? query.data.scripts.items : [];
    const cycleSchedule = Array.isArray(query.data?.schedule) ? query.data.schedule : [];

    setTasksVisible(false);
    setScriptsVisible(cycleScripts.some((item) => !["aprovado", "ajuste_solicitado"].includes(item?.approvalStatus)));
    setAgendaVisible(cycleSchedule.some((item) => !["realizado", "cancelado"].includes(item?.status)));
    setContractVisible(false);
    setFinanceVisible(false);
  }, [query.data?.cycle?.id]);

  const patchDeliverableApproval = (pieceId, statusKey, status) => {
    queryClient.setQueryData(portalQueryKey, (current) => {
      const snapshot = /** @type {any} */ (current);
      if (!snapshot) return current;
      return {
        ...snapshot,
        deliverables: Array.isArray(snapshot.deliverables)
          ? snapshot.deliverables.map((piece) => String(piece?.id || "") === String(pieceId)
            ? { ...piece, statusKey, status }
            : piece)
          : snapshot.deliverables,
      };
    });
  };

  const patchScriptApproval = (scriptId, approvalStatus) => {
    queryClient.setQueryData(portalQueryKey, (current) => {
      const snapshot = /** @type {any} */ (current);
      if (!snapshot) return current;
      return {
        ...snapshot,
        scripts: {
          ...(snapshot.scripts || {}),
          items: Array.isArray(snapshot.scripts?.items)
            ? snapshot.scripts.items.map((script) => String(script?.id || "") === String(scriptId)
              ? { ...script, approvalStatus }
              : script)
            : snapshot.scripts?.items,
        },
      };
    });
  };

  useEffect(() => {
    if (!token || !portalSession) return undefined;

    const replayPendingApprovals = async () => {
      const pending = readPendingPortalApprovals(token);
      if (!pending.length) return;

      const activeCycleId = String(query.data?.cycle?.id || selectedCycleId || "");
      pending
        .filter((item) => !activeCycleId || String(item.cycleId) === activeCycleId)
        .forEach((item) => {
          if (item.operation === "client_approve_script") patchScriptApproval(item.targetId, "aprovado");
          else patchDeliverableApproval(item.targetId, "aprovado", "Aprovado");
        });

      if (replayingApprovalsRef.current || (typeof navigator !== "undefined" && navigator.onLine === false)) return;

      replayingApprovalsRef.current = true;
      try {
        for (const item of pending) {
          try {
            const payload = {
              operation: item.operation,
              token,
              session: portalSession,
              cycleId: item.cycleId,
              ...(item.operation === "client_approve_script"
                ? { scriptId: item.targetId }
                : { pieceId: item.targetId }),
            };
            await unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", payload));
            clearPendingPortalApproval(token, item);
          } catch (error) {
            if (!isLikelyNetworkInterruption(error)) clearPendingPortalApproval(token, item);
          }
        }
        void queryClient.invalidateQueries({ queryKey: portalQueryKey });
      } finally {
        replayingApprovalsRef.current = false;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void replayPendingApprovals();
    };
    const onOnline = () => void replayPendingApprovals();

    void replayPendingApprovals();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
    };
  }, [token, portalSession, selectedCycleId, query.data?.cycle?.id, queryClient]);

  const runClientAction = async (operation, pieceId, comment = "") => {
    const cycleId = query.data?.cycle?.id || selectedCycleId;
    const isApproval = operation === "client_approve";
    const previousData = isApproval ? queryClient.getQueryData(portalQueryKey) : null;
    const pending = isApproval ? { operation, targetId: String(pieceId), cycleId: String(cycleId) } : null;

    if (isApproval) {
      rememberPendingPortalApproval(token, pending);
      patchDeliverableApproval(pieceId, "aprovado", "Aprovado");
    }

    try {
      const result = unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", {
        operation,
        token,
        session: portalSession,
        pieceId,
        cycleId,
        ...(comment ? { comment } : {}),
      }));
      if (pending) clearPendingPortalApproval(token, pending);
      if (operation === "client_request_changes") patchDeliverableApproval(pieceId, "producao", "Produção");
      void queryClient.invalidateQueries({ queryKey: portalQueryKey });
      return result;
    } catch (error) {
      const interrupted = isLikelyNetworkInterruption(error);
      if (isApproval && previousData && !interrupted) queryClient.setQueryData(portalQueryKey, previousData);
      if (pending && !interrupted) clearPendingPortalApproval(token, pending);
      throw error;
    }
  };

  const runScriptAction = async (operation, scriptId, comment = "") => {
    const cycleId = query.data?.cycle?.id || selectedCycleId;
    const isApproval = operation === "client_approve_script";
    const previousData = isApproval ? queryClient.getQueryData(portalQueryKey) : null;
    const pending = isApproval ? { operation, targetId: String(scriptId), cycleId: String(cycleId) } : null;

    setScriptBusyId(scriptId);
    setScriptActionError("");
    setScriptErrorId("");

    if (isApproval) {
      rememberPendingPortalApproval(token, pending);
      patchScriptApproval(scriptId, "aprovado");
    }

    try {
      await unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", {
        operation,
        token,
        session: portalSession,
        scriptId,
        cycleId,
        ...(comment ? { comment } : {}),
      }));
      if (pending) clearPendingPortalApproval(token, pending);
      if (operation === "client_request_script_changes") patchScriptApproval(scriptId, "ajuste_solicitado");
      setScriptFeedbackId("");
      setScriptFeedbackText("");
      void queryClient.invalidateQueries({ queryKey: portalQueryKey });
    } catch (error) {
      const interrupted = isLikelyNetworkInterruption(error);
      if (isApproval && previousData && !interrupted) queryClient.setQueryData(portalQueryKey, previousData);
      if (pending && !interrupted) clearPendingPortalApproval(token, pending);
      if (!interrupted) {
        setScriptErrorId(scriptId);
        setScriptActionError(error?.message || "Não foi possível concluir esta ação agora.");
      }
    } finally {
      setScriptBusyId("");
    }
  };

  const contractDocumentPayload = async () => {
    if (contractQuery.data?.contract) return contractQuery.data;
    const refreshed = await contractQuery.refetch();
    if (!refreshed.data?.contract) throw new Error("O contrato não está disponível agora.");
    return refreshed.data;
  };

  const previewPortalContract = async () => {
    setContractPdfBusy("preview");
    setContractActionError("");
    try {
      const payload = await contractDocumentPayload();
      const snapshot = payload.contract;
      await previewPdfHtml({
        title: `Contrato-${snapshot.numero_contrato}-${snapshot.document_version}`,
        html: contractDocumentWithAcceptanceToHtml(snapshot, snapshot.acceptance),
      });
    } catch (error) {
      setContractActionError(error?.message || "Não foi possível abrir a prévia do contrato.");
    } finally {
      setContractPdfBusy("");
    }
  };

  const downloadPortalContract = async () => {
    setContractPdfBusy("download");
    setContractActionError("");
    try {
      const payload = await contractDocumentPayload();
      const snapshot = payload.contract;
      const title = `Contrato-${snapshot.numero_contrato}-${snapshot.document_version}`;
      await downloadPdfHtmlDirect({
        title,
        fileName: `${title}.pdf`,
        html: contractDocumentWithAcceptanceToHtml(snapshot, snapshot.acceptance),
      });
    } catch (error) {
      setContractActionError(error?.message || "Não foi possível baixar o contrato.");
    } finally {
      setContractPdfBusy("");
    }
  };

  const openContractAcceptance = async () => {
    setContractPdfBusy("accept");
    setContractActionError("");
    try {
      const payload = await contractDocumentPayload();
      const snapshot = payload.contract;
      const party = snapshot.contratante_snapshot || {};
      setContractSignerName(String(party.representante_legal_nome || party.nome_legal || "").trim());
      setContractPin("");
      setContractConfirmed(false);
      setContractModalOpen(true);
    } catch (error) {
      setContractActionError(error?.message || "Não foi possível preparar o aceite do contrato.");
    } finally {
      setContractPdfBusy("");
    }
  };

  const acceptPortalContract = async () => {
    if (contractSignerName.trim().length < 3 || contractPin.length !== 4 || !contractConfirmed) return;
    setContractAccepting(true);
    setContractActionError("");
    try {
      await unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", {
        operation: "public_contract_accept",
        token,
        session: portalSession,
        signerName: contractSignerName.trim(),
        pin: contractPin,
        confirmed: true,
        cycleId: query.data?.cycle?.id || selectedCycleId,
      }));
      await Promise.all([query.refetch(), contractQuery.refetch()]);
      setContractModalOpen(false);
      setContractPin("");
      setContractConfirmed(false);
    } catch (error) {
      setContractActionError(error?.message || "Não foi possível registrar o aceite do contrato.");
    } finally {
      setContractAccepting(false);
    }
  };

  const verifyPin = async (event) => {
    event.preventDefault();
    const normalized = String(pin || "").replace(/\D/g, "").slice(0, 4);
    if (!/^\d{4}$/.test(normalized)) {
      setPinError("Digite os 4 números do PIN.");
      return;
    }
    setPinLoading(true);
    setPinError("");
    try {
      const result = unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", { operation: "verify_pin", token, pin: normalized }));
      if (!result?.session) throw new Error("Não foi possível liberar o acesso.");
      if (!globalMode) sessionStorage.setItem(sessionKey, result.session);
      setPortalSession(result.session);
      setPin("");
    } catch (error) {
      setPinError(error?.message || "PIN incorreto.");
    } finally {
      setPinLoading(false);
    }
  };

  if (!portalSession) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-5 text-foreground">
        <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-next-purple/20 bg-next-purple/10 text-next-purple"><LockKeyhole className="h-5 w-5" /></div>
          <div className="mt-4 text-center"><h1 className="mt-5 text-xl font-black">Portal do Cliente</h1><p className="mt-2 text-sm text-muted-foreground">Digite o PIN de 4 números enviado para você.</p></div>
          <form onSubmit={verifyPin} className="mt-5">
            <input value={pin} onChange={(event) => { setPin(event.target.value.replace(/\D/g, "").slice(0, 4)); setPinError(""); }} inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" maxLength={4} autoFocus aria-label="PIN de acesso" placeholder="••••" className="h-14 w-full rounded-2xl border border-border bg-background px-4 text-center text-2xl font-black tracking-[0.45em] outline-none focus:border-next-purple/60" />
            {pinError ? <p role="alert" className="mt-2 text-center text-xs text-red-400">{pinError}</p> : null}
            <button type="submit" disabled={pinLoading || pin.length !== 4} className="mt-4 min-h-12 w-full rounded-2xl bg-next-purple px-4 py-3 text-sm font-black text-white disabled:opacity-50">{pinLoading ? "Verificando..." : "Acessar portal"}</button>
          </form>
          <div className="mt-4 flex justify-center"><ClientPortalInstallTip /></div>
        </div>
      </main>
    );
  }

  if (query.isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-background"><div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" /></div>;
  }

  if (query.error || !query.data?.cycle) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
        <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-8 text-center">
          <h1 className="text-xl font-black">Portal do Cliente indisponível</h1>
          <p className="mt-2 text-sm text-muted-foreground">O link pode ter sido revogado, expirado ou o ciclo não está mais disponível.</p>
        </div>
      </div>
    );
  }

  const { company = {}, portal = { cycles: [], currentCycleId: "", selectedCycleId: "" }, cycle, metrics, tasks = [], schedule = [], contract: contractSummary = { available: false }, finance = { openTotal: 0, paidTotal: 0, nextDueDate: "", items: [] }, scripts = { available: false, folderUrl: "", items: [] }, deliverables = [] } = query.data;
  const currentCycleOption = Array.isArray(portal.cycles)
    ? portal.cycles.find((item) => String(item?.id || "") === String(portal.currentCycleId || "")) || null
    : null;
  const historyCycleOptions = Array.isArray(portal.cycles)
    ? portal.cycles
        .filter((item) => String(item?.id || "") !== String(portal.currentCycleId || ""))
        .sort((a, b) => String(b?.month || "").localeCompare(String(a?.month || "")))
    : [];
  const historySelectValue = String(cycle.id || "") === String(portal.currentCycleId || "") ? "__current__" : String(cycle.id || "");
  const currentPeriodLabel = currentCycleOption
    ? historyMonth(currentCycleOption.month, currentCycleOption.dueDate)
    : historyMonth(cycle.month, cycle.dueDate);
  const handleHistoryChange = (value) => {
    if (value === "__current__") {
      setSelectedCycleId("");
      return;
    }
    setSelectedCycleId(value);
  };
  const files = Array.isArray(filesQuery.data?.files) ? filesQuery.data.files : [];
  const companyDocument = formatBrazilDocument(company.document);
  const companyLogoUrl = String(company.logoUrl || "").trim();
  const companyName = String(company.name || company.legalName || "Portal do Cliente").trim();
  document.title = `Portal Cliente | ${companyName}`;
  const hasFinancialData = Array.isArray(finance.items) && finance.items.length > 0;
  const openFinanceItems = hasFinancialData ? finance.items.filter((item) => ["pendente", "parcial", "atrasado"].includes(item.statusKey)) : [];
  const financeCutoffMonth = finance.visibleThroughMonth || "";
  const financePeriodLabel = financeCutoffMonth ? (financeCutoffMonth === cycle.month ? cyclePeriodLabel(cycle.month, cycle.dueDate) : competencyLabel(financeCutoffMonth)) : "Ciclo ainda não iniciado";
  const previousMonthDebts = openFinanceItems.filter((item) => item.competency && item.competency < financeCutoffMonth);
  const currentMonthDebts = openFinanceItems.filter((item) => item.competency === financeCutoffMonth);
  const paidFinanceItems = hasFinancialData ? finance.items.filter((item) => item.statusKey === "pago") : [];
  const portalToday = new Date().toISOString().slice(0, 10);
  const overdueItems = openFinanceItems.filter((item) => item.statusKey === "atrasado" || (item.dueDate && item.dueDate < portalToday));
  const oldestOverdueItem = overdueItems
    .filter((item) => item.dueDate)
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0] || null;
  const overdueDays = oldestOverdueItem?.dueDate
    ? Math.max(1, Math.floor((Date.parse(`${portalToday}T00:00:00Z`) - Date.parse(`${oldestOverdueItem.dueDate}T00:00:00Z`)) / 86_400_000))
    : 0;
  const notificationItems = Array.isArray(notificationsQuery.data?.items) ? notificationsQuery.data.items : [];
  const unreadNotificationCount = Number(notificationsQuery.data?.unreadCount || 0);

  const markPortalNotificationRead = async (item) => {
    const directDriveUrl = /^https:\/\/drive\.google\.com\//i.test(String(item?.url || "")) ? String(item.url) : "";
    if (directDriveUrl) {
      const opened = window.open(directDriveUrl, "_blank");
      if (opened) opened.opener = null;
      else window.location.assign(directDriveUrl);
    }

    if (!item?.read) {
      queryClient.setQueryData(notificationsQueryKey, (/** @type {{unreadCount?:number, items?:Array<{key:string,read?:boolean}>}} */ current) => {
        if (!current) return current;
        return {
          ...current,
          unreadCount: Math.max(0, Number(current.unreadCount || 0) - 1),
          items: Array.isArray(current.items)
            ? current.items.map((notification) => notification.key === item.key ? { ...notification, read: true } : notification)
            : current.items,
        };
      });
      void base44.functions.invoke("cycleShare", {
        operation: "portal_mark_notification_read",
        token,
        session: portalSession,
        cycleId: query.data?.cycle?.id || selectedCycleId,
        key: item.key,
      }).finally(() => {
        void queryClient.invalidateQueries({ queryKey: notificationsQueryKey });
      });
    }
    if (directDriveUrl) {
      setNotificationsOpen(false);
      return;
    }
    if (item?.target === "scripts") setScriptsVisible(true);
    if (item?.target === "agenda") setAgendaVisible(true);
    if (item?.target === "finance") setFinanceVisible(true);
    if (item?.target === "contract") setContractVisible(true);
    setNotificationsOpen(false);
    window.setTimeout(() => {
      const element = document.getElementById(`portal-${item?.target || ""}`);
      element?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const markAllPortalNotificationsRead = () => {
    const keys = notificationItems.filter((item) => !item.read).map((item) => item.key);
    if (!keys.length) return;
    const keySet = new Set(keys);
    queryClient.setQueryData(notificationsQueryKey, (/** @type {{unreadCount?:number, items?:Array<{key:string,read?:boolean}>}} */ current) => {
      if (!current) return current;
      return {
        ...current,
        unreadCount: 0,
        items: Array.isArray(current.items)
          ? current.items.map((notification) => keySet.has(notification.key) ? { ...notification, read: true } : notification)
          : current.items,
      };
    });
    void base44.functions.invoke("cycleShare", {
      operation: "portal_mark_all_notifications_read",
      token,
      session: portalSession,
      cycleId: query.data?.cycle?.id || selectedCycleId,
      keys,
    }).finally(() => {
      void queryClient.invalidateQueries({ queryKey: notificationsQueryKey });
    });
  };

  const nextRecording = Array.isArray(schedule)
    ? schedule.filter((item) => item.type === "gravacao" && item.status !== "realizado" && item.date).sort((a, b) => `${a.date} ${a.startTime || ""}`.localeCompare(`${b.date} ${b.startTime || ""}`))[0]
    : null;
  const scriptItems = Array.isArray(scripts.items) ? scripts.items : [];
  const scriptWaitingCount = scriptItems.filter((item) => !["aprovado", "ajuste_solicitado"].includes(item.approvalStatus)).length;
  const pendingScheduleCount = Array.isArray(schedule) ? schedule.filter((item) => item.status !== "realizado").length : 0;
  const nextScheduleItem = Array.isArray(schedule)
    ? schedule.find((item) => item.status !== "realizado") || schedule[0] || null
    : null;
  const deliverableWaitingCount = Array.isArray(deliverables) ? deliverables.filter((item) => item.statusKey === "aguardando_aprovacao").length : 0;
  const attentionItems = [
    scriptWaitingCount ? { key: "scripts", label: `${scriptWaitingCount} ${scriptWaitingCount === 1 ? "roteiro aguardando" : "roteiros aguardando"} aprovação`, target: "portal-scripts" } : null,
    deliverableWaitingCount ? { key: "deliveries", label: `${deliverableWaitingCount} ${deliverableWaitingCount === 1 ? "entrega aguardando" : "entregas aguardando"} aprovação`, target: "portal-deliverables" } : null,
    contractSummary.available && !contractSummary.accepted ? { key: "contract", label: "Contrato aguardando seu aceite", target: "portal-contract" } : null,
    overdueItems.length ? { key: "finance", label: `${overdueItems.length} ${overdueItems.length === 1 ? "cobrança vencida" : "cobranças vencidas"}`, target: "portal-finance" } : null,
  ].filter(Boolean);
  const scrollToPortalSection = (id) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (id === "portal-home") {
      window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <main className="cycle-client-portal min-h-screen bg-background text-foreground">
      <div className="cycle-client-glow cycle-client-glow--pink" />
      <div className="cycle-client-glow cycle-client-glow--cyan" />
      <div className={`cycle-client-portal-content relative mx-auto flex max-w-6xl flex-col px-3 pt-3 sm:px-6 sm:pb-10 sm:pt-7 lg:px-8 ${globalMode ? "pb-28" : "pb-8"}`}>
        <header className="cycle-client-brandbar relative z-[300] order-1 mb-3 flex items-center justify-between gap-3 overflow-visible rounded-xl border border-border/70 bg-card/75 px-3 py-2.5 backdrop-blur-xl sm:mb-5 sm:rounded-2xl sm:px-5 sm:py-3">
          <div className="min-w-0">
            {companyLogoUrl && !portalLogoFailed ? <img src={companyLogoUrl} alt={`Logo ${companyName}`} onError={() => setPortalLogoFailed(true)} className="h-10 max-w-[7rem] object-contain object-left sm:h-12 sm:max-w-[10rem]" /> : <p className="max-w-[12rem] truncate text-sm font-black sm:text-base">{companyName}</p>}
            {companyDocument.value ? <p className="mt-1 hidden truncate text-[10px] uppercase tracking-[0.12em] text-muted-foreground/75 sm:block">{companyDocument.label} {companyDocument.value}</p> : null}
          </div>
          <div className="relative flex shrink-0 items-center gap-2">
            <ClientPortalInstallTip compact />
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((value) => !value)}
                aria-label={unreadNotificationCount ? `Notificações, ${unreadNotificationCount} não lidas` : "Notificações"}
                className="relative flex h-9 w-9 items-center justify-center rounded-full bg-transparent text-foreground/70 transition hover:text-foreground"
              >
                <Bell className="h-5 w-5" />
                {unreadNotificationCount > 0 ? <span className="absolute -right-1 -top-1 flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-next-pink px-1 text-[8px] font-black text-white">{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</span> : null}
              </button>
              {notificationsOpen ? (
                <>
                  {typeof document !== "undefined" ? createPortal(
                    <div className="fixed left-3 right-3 top-[calc(env(safe-area-inset-top)+4.75rem)] z-[400] max-h-[calc(100dvh-env(safe-area-inset-top)-5.5rem)] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl sm:hidden">
                      <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
                        <div>
                          <p className="text-sm font-black">Notificações</p>
                          <p className="text-[10px] text-muted-foreground">{unreadNotificationCount ? `${unreadNotificationCount} não lidas` : "Tudo em dia"}</p>
                        </div>
                        <div className="flex items-center gap-1">
                          {unreadNotificationCount ? <button type="button" onClick={() => void markAllPortalNotificationsRead()} className="rounded-lg px-2 py-1 text-[10px] font-bold text-next-cyan hover:bg-next-cyan/10"><Check className="mr-1 inline h-3 w-3" />Marcar lidas</button> : null}
                          <button type="button" onClick={() => setNotificationsOpen(false)} aria-label="Fechar notificações" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button>
                        </div>
                      </div>
                      <div className="max-h-[calc(100dvh-env(safe-area-inset-top)-10rem)] overflow-y-auto">
                        {!notificationItems.length ? <div className="p-5 text-center"><Bell className="mx-auto h-5 w-5 text-muted-foreground" /><p className="mt-2 text-sm font-semibold">Nenhuma notificação agora</p></div> : null}
                        {notificationItems.map((item) => (
                          <button key={item.key} type="button" onClick={() => void markPortalNotificationRead(item)} className={`flex w-full gap-3 border-b border-border/60 px-3 py-3 text-left last:border-b-0 hover:bg-foreground/[0.035] ${item.read ? "opacity-60" : "bg-next-pink/[0.035]"}`}>
                            <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${item.priority === "alta" ? "bg-next-pink" : "bg-next-cyan"}`} />
                            <span className="min-w-0 flex-1">
                              <strong className="block text-xs text-foreground">{item.title}</strong>
                              <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{item.message}</span>
                              <span className="mt-1.5 block text-[9px] font-semibold text-muted-foreground/70">{portalRelativeDate(item.createdAt)}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>,
                    document.body,
                  ) : null}

                  <div className="absolute right-0 top-11 z-[450] hidden w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl sm:block">
                    <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
                      <div>
                        <p className="text-sm font-black">Notificações</p>
                        <p className="text-[10px] text-muted-foreground">{unreadNotificationCount ? `${unreadNotificationCount} não lidas` : "Tudo em dia"}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        {unreadNotificationCount ? <button type="button" onClick={() => void markAllPortalNotificationsRead()} className="rounded-lg px-2 py-1 text-[10px] font-bold text-next-cyan hover:bg-next-cyan/10"><Check className="mr-1 inline h-3 w-3" />Marcar lidas</button> : null}
                        <button type="button" onClick={() => setNotificationsOpen(false)} aria-label="Fechar notificações" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button>
                      </div>
                    </div>
                    <div className="max-h-[min(60vh,430px)] overflow-y-auto">
                      {!notificationItems.length ? <div className="p-5 text-center"><Bell className="mx-auto h-5 w-5 text-muted-foreground" /><p className="mt-2 text-sm font-semibold">Nenhuma notificação agora</p></div> : null}
                      {notificationItems.map((item) => (
                        <button key={item.key} type="button" onClick={() => void markPortalNotificationRead(item)} className={`flex w-full gap-3 border-b border-border/60 px-3 py-3 text-left last:border-b-0 hover:bg-foreground/[0.035] ${item.read ? "opacity-60" : "bg-next-pink/[0.035]"}`}>
                          <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${item.priority === "alta" ? "bg-next-pink" : "bg-next-cyan"}`} />
                          <span className="min-w-0 flex-1">
                            <strong className="block text-xs text-foreground">{item.title}</strong>
                            <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{item.message}</span>
                            <span className="mt-1.5 block text-[9px] font-semibold text-muted-foreground/70">{portalRelativeDate(item.createdAt)}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </header>

        {(overdueItems.length > 0 && debtNoticeVisible) || (nextRecording && recordingNoticeVisible) ? (
          <div className="order-2 mb-4 space-y-2">
            {overdueItems.length > 0 && debtNoticeVisible ? (
              <div role="status" className={`flex items-start gap-3 rounded-2xl border p-3.5 sm:p-4 ${overdueItems.length ? "border-red-400/25 bg-red-400/[0.08]" : "border-amber-400/25 bg-amber-400/[0.07]"}`}>
                <AlertTriangle className={`mt-0.5 h-5 w-5 shrink-0 ${overdueItems.length ? "text-red-300" : "text-amber-300"}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black">Cobrança vencida</p>
                  <p className="mt-1 text-xs text-muted-foreground">{overdueItems.length} cobrança(s) em atraso. Consulte o Financeiro abaixo.</p>
                </div>
                <button type="button" onClick={() => setDebtNoticeVisible(false)} aria-label="Fechar aviso financeiro" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground"><X className="h-4 w-4" /></button>
              </div>
            ) : null}
            {nextRecording && recordingNoticeVisible ? (
              <RecordingNotice item={nextRecording} onClose={() => setRecordingNoticeVisible(false)} />
            ) : null}
          </div>
        ) : null}

        {globalMode ? (
          <section className="order-3 mb-3 rounded-2xl border border-border/70 bg-card/[0.78] p-3.5 sm:mb-5 sm:p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-next-pink">Precisa de você</p>
                <p className="mt-1 text-sm font-black">{attentionItems.length ? `${attentionItems.length} ${attentionItems.length === 1 ? "ação pendente" : "ações pendentes"}` : "Tudo em dia"}</p>
              </div>
              {!attentionItems.length ? <CheckCircle2 className="h-5 w-5 text-emerald-300" /> : <AlertTriangle className="h-5 w-5 text-amber-300" />}
            </div>
            {attentionItems.length ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {attentionItems.map((item) => (
                  <button key={item.key} type="button" onClick={() => scrollToPortalSection(item.target)} className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border bg-background/40 px-3 text-left text-xs font-bold transition hover:border-next-pink/30">
                    <span>{item.label}</span><ChevronDown className="-rotate-90 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </button>
                ))}
              </div>
            ) : <p className="mt-1.5 text-xs text-muted-foreground">Você não tem nenhuma aprovação, cobrança ou aceite pendente agora.</p>}
          </section>
        ) : null}

        <section id="portal-home" className="cycle-client-hero relative order-3 mb-4 overflow-hidden rounded-2xl border border-border/70 bg-card/[0.85] shadow-xl shadow-black/5 sm:mb-6 sm:rounded-[1.75rem]">
          <div className="cycle-client-hero-grid" />

          <div className="relative z-10 p-3.5 sm:hidden">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[9px] font-black uppercase tracking-[0.16em] text-next-cyan">Acompanhamento</p>
              <span className="shrink-0 rounded-full border border-next-cyan/20 bg-next-cyan/10 px-2 py-1 text-[9px] font-bold text-next-cyan">{cycle.status}</span>
            </div>

            <h1 className="mt-1.5 line-clamp-1 text-[1.3rem] font-black leading-tight tracking-[-0.035em] text-foreground">{cycle.clientName}</h1>

            <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
              <span className="truncate font-semibold text-next-pink">{cyclePeriodLabel(cycle.month, cycle.dueDate)}</span>
              {cycle.dueDate ? <><span className="text-border">•</span><span className="shrink-0">Prazo {formatDateBR(cycle.dueDate)}</span></> : null}
            </div>

            <div className="mt-3 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-[9px] font-semibold text-muted-foreground">Progresso</span>
                  <strong className="text-[11px] font-black text-foreground">{cycle.progress}%</strong>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
                  <div className="h-full rounded-full bg-gradient-to-r from-next-pink via-next-purple to-next-cyan" style={{ width: `${cycle.progress}%` }} />
                </div>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-[0.78fr_0.92fr_1.3fr] gap-1.5">
              <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background/35 px-2 py-1.5">
                <span className="text-[8px] text-muted-foreground">Etapas</span>
                <strong className="text-[10px] font-black">{metrics.tasksCompleted}/{metrics.tasksTotal}</strong>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background/35 px-2 py-1.5">
                <span className="text-[8px] text-muted-foreground">Entregas</span>
                <strong className="text-[10px] font-black">{metrics.deliverablesCompleted}/{metrics.deliverablesTotal}</strong>
              </div>
              <label className="relative flex min-w-0 items-center rounded-lg border border-border/70 bg-background/35 px-2 py-1.5">
                <span className="sr-only">Período</span>
                <select
                  value={historySelectValue}
                  onChange={(event) => handleHistoryChange(event.target.value)}
                  className="min-w-0 w-full appearance-none truncate bg-transparent pr-4 text-[9px] font-black capitalize text-foreground outline-none"
                  aria-label="Período"
                >
                  <option value="__current__">{currentPeriodLabel}</option>
                  {historyCycleOptions.length ? (
                    <optgroup label="Histórico">
                      {historyCycleOptions.map((item) => <option key={item.id} value={item.id}>{historyMonth(item.month, item.dueDate)}</option>)}
                    </optgroup>
                  ) : null}
                </select>
                <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-muted-foreground" />
              </label>
            </div>
          </div>

          <div className="relative z-10 hidden sm:grid sm:grid-cols-[minmax(0,1.15fr)_minmax(240px,0.85fr)_auto] sm:items-center sm:gap-6 sm:px-6 sm:py-5 lg:px-7 lg:py-6">
            <div className="min-w-0">
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-next-cyan">Acompanhamento</p>
              <h1 className="mt-2 truncate text-3xl font-black leading-none tracking-[-0.04em] text-foreground lg:text-4xl">{cycle.clientName}</h1>
              <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted-foreground">
                <span className="rounded-full border border-next-pink/20 bg-next-pink/[0.08] px-2.5 py-1 font-semibold text-next-pink">{cyclePeriodLabel(cycle.month, cycle.dueDate)}</span>
                {cycle.dueDate ? <span>Prazo {formatDateBR(cycle.dueDate)}</span> : null}
              </div>
              {cycle.planName ? <p className="mt-2 truncate text-xs text-muted-foreground/75">{cycle.planName}</p> : null}
            </div>

            <div className="min-w-0">
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <span className="text-[10px] font-semibold text-muted-foreground">Progresso</span>
                <strong className="text-sm font-black text-foreground">{cycle.progress}%</strong>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-foreground/10">
                <div className="h-full rounded-full bg-gradient-to-r from-next-pink via-next-purple to-next-cyan" style={{ width: `${cycle.progress}%` }} />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="flex items-center justify-between rounded-xl border border-border/70 bg-background/35 px-3 py-2">
                  <span className="text-[10px] text-muted-foreground">Etapas</span>
                  <strong className="text-sm font-black">{metrics.tasksCompleted}/{metrics.tasksTotal}</strong>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-border/70 bg-background/35 px-3 py-2">
                  <span className="text-[10px] text-muted-foreground">Entregas</span>
                  <strong className="text-sm font-black">{metrics.deliverablesCompleted}/{metrics.deliverablesTotal}</strong>
                </div>
                <label className="relative flex min-w-0 items-center rounded-xl border border-border/70 bg-background/35 px-3 py-2">
                  <span className="sr-only">Período</span>
                  <select
                    value={historySelectValue}
                    onChange={(event) => handleHistoryChange(event.target.value)}
                    className="min-w-0 w-full appearance-none truncate bg-transparent pr-5 text-[10px] font-black capitalize text-foreground outline-none"
                    aria-label="Período"
                  >
                    <option value="__current__">{currentPeriodLabel}</option>
                    {historyCycleOptions.length ? (
                      <optgroup label="Histórico">
                        {historyCycleOptions.map((item) => <option key={item.id} value={item.id}>{historyMonth(item.month, item.dueDate)}</option>)}
                      </optgroup>
                    ) : null}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-muted-foreground" />
                </label>
              </div>
            </div>

            <div className="flex min-w-[112px] flex-col items-end gap-2 self-start">
              <span className="shrink-0 rounded-full border border-next-cyan/20 bg-next-cyan/10 px-3 py-1.5 text-[10px] font-bold text-next-cyan">{cycle.status}</span>
            </div>
          </div>
        </section>

        {Array.isArray(tasks) && tasks.length > 0 ? (
          <section className="cycle-client-section order-4 mb-4 overflow-hidden rounded-2xl border border-border/70 bg-card/[0.78] sm:mb-6 sm:rounded-3xl">
            <button
              type="button"
              onClick={() => setTasksVisible((visible) => !visible)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left sm:px-5 sm:py-4"
              aria-expanded={tasksVisible}
            >
              <div className="min-w-0">
                <p className="text-[9px] font-black uppercase tracking-[0.2em] text-next-cyan">Andamento do período</p>
                <h2 className="mt-0.5 text-base font-black sm:text-lg">Etapas</h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{metrics.tasksCompleted}/{metrics.tasksTotal} concluídas</p>
              </div>
              <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition ${tasksVisible ? "rotate-180" : ""}`} />
            </button>
            {tasksVisible ? (
              <div className="border-t border-border px-3 py-2.5 sm:px-4">
                <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                  {tasks.map((task) => (
                    <div key={task.id} className="flex min-h-11 items-center justify-between gap-1.5 rounded-lg border border-border/60 bg-background/30 px-2.5 py-2 sm:px-3">
                      <p className="min-w-0 flex-1 truncate text-[10px] font-bold leading-4 text-foreground sm:text-xs">{task.title}</p>
                      <span className={`shrink-0 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[8px] font-bold sm:px-2 sm:text-[9px] ${task.statusKey === "concluida" ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300" : task.statusKey === "em_andamento" ? "border-next-cyan/20 bg-next-cyan/10 text-next-cyan" : "border-border bg-secondary text-muted-foreground"}`}>
                        {task.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {scripts.available ? (
          <section id="portal-scripts" className="cycle-client-section order-5 mb-4 overflow-hidden rounded-2xl border border-border/70 bg-card/[0.78] sm:mb-6 sm:rounded-3xl">
            <button
              type="button"
              onClick={() => setScriptsVisible((visible) => !visible)}
              aria-expanded={scriptsVisible}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left sm:px-5 sm:py-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-next-pink/20 bg-next-pink/10 text-next-pink"><FileText className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <h2 className="text-base font-black sm:text-lg">Roteiros</h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {scriptItems.length} {scriptItems.length === 1 ? "arquivo" : "arquivos"}{scriptWaitingCount ? ` · ${scriptWaitingCount} aguardando aprovação` : " · sem pendências"}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {scriptWaitingCount ? <span className="rounded-full border border-amber-400/20 bg-amber-400/10 px-2 py-0.5 text-[9px] font-bold text-amber-200">Revisar</span> : null}
                <ChevronDown className={`h-4 w-4 text-muted-foreground transition ${scriptsVisible ? "rotate-180" : ""}`} />
              </div>
            </button>

            {scriptsVisible && scriptItems.length > 0 ? (
              <div className="space-y-2 border-t border-border px-3 py-3 sm:px-4">
                {scriptItems.map((script, index) => {
                  const approval = scriptApprovalMeta(script.approvalStatus);
                  const waiting = script.approvalStatus !== "aprovado" && script.approvalStatus !== "ajuste_solicitado";
                  const adjustmentRequested = script.approvalStatus === "ajuste_solicitado";
                  return (
                    <article key={script.id || index} className="rounded-2xl border border-border bg-background/35 p-3.5 sm:p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-black">{script.title || `Roteiro ${index + 1}`}</p>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {script.savedAt ? `Atualizado em ${formatDateBR(String(script.savedAt).slice(0, 10))}` : "PDF disponível para conferência"}
                          </p>
                        </div>
                        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold ${approval.className}`}>{approval.label}</span>
                      </div>

                      {script.pdfUrl ? (
                        <a href={script.pdfUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-[11px] font-bold text-foreground">
                          <FileText className="h-3.5 w-3.5 text-next-pink" /> Abrir roteiro <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}

                      {waiting ? (
                        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-3">
                          <button
                            type="button"
                            disabled={scriptBusyId === script.id}
                            onClick={() => void runScriptAction("client_approve_script", script.id)}
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                          >
                            {scriptBusyId === script.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                            Aprovar
                          </button>
                          <button
                            type="button"
                            disabled={scriptBusyId === script.id}
                            onClick={() => { setScriptFeedbackId(script.id); setScriptFeedbackText(""); setScriptActionError(""); setScriptErrorId(""); }}
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground disabled:opacity-50"
                          >
                            <MessageSquareText className="h-4 w-4" /> Solicitar ajuste
                          </button>
                        </div>
                      ) : null}

                      {scriptFeedbackId === script.id && waiting ? (
                        <div className="mt-3 rounded-xl border border-border bg-card p-3">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <p className="text-xs font-bold">O que precisa ser ajustado?</p>
                            <button type="button" onClick={() => { setScriptFeedbackId(""); setScriptFeedbackText(""); setScriptActionError(""); setScriptErrorId(""); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground" aria-label="Cancelar solicitação de ajuste do roteiro">
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                          <textarea
                            value={scriptFeedbackText}
                            onChange={(event) => setScriptFeedbackText(event.target.value)}
                            rows={3}
                            maxLength={2000}
                            placeholder="Ex.: mudar o gancho do vídeo 2 e deixar o fechamento mais direto."
                            className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-next-pink/40"
                          />
                          <button
                            type="button"
                            disabled={scriptBusyId === script.id || scriptFeedbackText.trim().length < 3}
                            onClick={() => void runScriptAction("client_request_script_changes", script.id, scriptFeedbackText.trim())}
                            className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                          >
                            {scriptBusyId === script.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquareText className="h-4 w-4" />}
                            Enviar ajuste
                          </button>
                        </div>
                      ) : null}

                      {adjustmentRequested ? (
                        <div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2.5">
                          <p className="text-xs font-bold text-amber-200">Ajuste enviado</p>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">A equipe vai revisar o roteiro. Quando a nova versão for publicada, a aprovação será liberada novamente.</p>
                        </div>
                      ) : null}

                      {scriptActionError && scriptErrorId === script.id ? <p className="mt-2 text-xs text-red-300">{scriptActionError}</p> : null}
                    </article>
                  );
                })}
              </div>
            ) : null}
          </section>
        ) : null}

        <div id="portal-deliverables" className="order-6">
        <CycleClientFileGallery
          key={cycle.id}
          files={files}
          deliverables={deliverables}
          folderUrl={cycle.deliverablesFolderUrl}
          selectedMediaFolderUrl={cycle.selectedMediaFolderUrl}
          loading={filesQuery.isLoading || filesQuery.isFetching}
          portalToken={token}
          portalSession={portalSession}
          onClientAction={cycle.archived === true ? undefined : runClientAction}
        />
        </div>

        {Array.isArray(schedule) && schedule.length > 0 ? (
          <section id="portal-agenda" className="cycle-client-section cycle-client-section--agenda order-7 mb-4 overflow-hidden rounded-2xl border border-border/70 bg-card/[0.78] sm:mb-6 sm:rounded-3xl">
            <button
              type="button"
              onClick={() => setAgendaVisible((visible) => !visible)}
              aria-expanded={agendaVisible}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left sm:px-5 sm:py-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-next-cyan/20 bg-next-cyan/10 text-next-cyan">
                  <CalendarClock className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-black sm:text-lg">Agenda</h2>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {pendingScheduleCount > 0 && nextScheduleItem ? `${formatDateBR(nextScheduleItem.date)}${nextScheduleItem.startTime ? ` · ${nextScheduleItem.startTime}` : ""}` : `${schedule.length} ${schedule.length === 1 ? "registro realizado" : "registros realizados"}`}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[10px] font-semibold text-muted-foreground">{schedule.length}</span>
                <ChevronDown className={`h-4 w-4 text-muted-foreground transition ${agendaVisible ? "rotate-180" : ""}`} />
              </div>
            </button>

            {agendaVisible ? (
            <div className="grid gap-2 border-t border-border px-3 py-3 sm:grid-cols-2 sm:px-4">
              {schedule.map((item) => {
                const isRecording = item.type === "gravacao";
                const isPublication = item.type === "publicacao";
                const displayTitle = compactScheduleTitle(item, cycle.clientName);
                return (
                  <article key={item.id} className={`cycle-client-agenda-card rounded-2xl border p-4 ${item.status === "realizado" ? "border-emerald-400/20 bg-emerald-400/[0.045]" : "border-border/80 bg-background/[0.35]"}`}>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          {isRecording ? <Video className="h-4 w-4 text-next-pink" /> : <CalendarClock className="h-4 w-4 text-next-cyan" />}
                          <span>{isRecording ? "Gravação" : isPublication ? "Publicação" : item.type === "reuniao" ? "Reunião" : item.type === "visita" ? "Visita" : "Agendamento"}</span>
                        </div>
                        {displayTitle ? <h3 className="mt-1 font-bold">{displayTitle}</h3> : null}
                        <p className="mt-1 text-sm text-muted-foreground">
                          {formatDateBR(item.date)}{item.startTime ? ` · ${item.startTime}` : ""}{item.endTime ? ` às ${item.endTime}` : ""}
                        </p>
                        {item.location ? <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" /> {item.location}</p> : null}
                      </div>
                      <span className={`shrink-0 self-start rounded-full border px-2.5 py-1 text-[10px] font-semibold ${item.status === "realizado" ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300" : "border-next-cyan/20 bg-next-cyan/10 text-next-cyan"}`}>
                        {item.status === "realizado" ? "Realizado" : "Agendado"}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
            ) : null}
          </section>
        ) : null}

        {hasFinancialData ? (
          <section id="portal-finance" className="cycle-client-section order-8 mb-4 overflow-hidden rounded-2xl border border-border/70 bg-card/[0.78] sm:mb-6 sm:rounded-3xl">
            <button
              type="button"
              onClick={() => setFinanceVisible((visible) => !visible)}
              aria-expanded={financeVisible}
              aria-controls="cycle-client-finance"
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-foreground/[0.025] sm:px-5 sm:py-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-next-purple/20 bg-next-purple/10 text-next-purple">
                  <WalletCards className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-black sm:text-lg">Cobranças</h2>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{financeVisible ? `${financeCutoffMonth ? `Até ${financePeriodLabel}` : financePeriodLabel} · ${openFinanceItems.length} pendência(s)` : "Valores ocultos"}</p>
                </div>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-background/50 text-muted-foreground transition hover:border-next-cyan/30 hover:text-next-cyan" title={financeVisible ? "Ocultar valores" : "Mostrar valores"}>
                {financeVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </span>
            </button>

            {financeVisible ? (
              <div id="cycle-client-finance" className="border-t border-border px-3 pb-4 pt-1 sm:px-6 sm:pb-6">
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <div className="col-span-2 rounded-2xl border border-border bg-background/40 p-4 sm:col-span-1">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground"><WalletCards className="h-4 w-4 text-amber-300" /> Saldo em aberto</div>
                    <p className="mt-1.5 text-2xl font-black tabular-nums">{formatCurrency(finance.openTotal)}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground">{financeCutoffMonth ? `Até ${financePeriodLabel}` : "Aguardando início do ciclo"}</p>
                  </div>
                  <div className={`min-w-0 rounded-2xl border p-3 sm:p-4 ${overdueItems.length ? "border-red-400/20 bg-red-400/[0.045]" : "border-border bg-background/40"}`}>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-300" /> Total vencido</div>
                    <p className="mt-1.5 text-base font-black tabular-nums text-red-200 sm:text-xl">{formatCurrency(finance.overdueTotal || 0)}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground">{overdueItems.length ? `${overdueItems.length} cobrança(s) · até ${overdueDays} dias` : "Sem atrasos"}</p>
                  </div>
                  <div className="min-w-0 rounded-2xl border border-border bg-background/40 p-3 sm:p-4">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><CalendarClock className="h-3.5 w-3.5 shrink-0 text-next-purple" /> A vencer</div>
                    <p className="mt-1.5 text-base font-black tabular-nums sm:text-xl">{formatCurrency(finance.upcomingTotal || 0)}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground">{finance.nextDueDate ? `Próximo: ${formatDateBR(finance.nextDueDate)}` : "Sem próximos vencimentos"}</p>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">Pago até aqui: <strong className="text-emerald-300">{formatCurrency(finance.paidTotal)}</strong> · Períodos futuros não entram neste saldo.</p>

                <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-background/25">
                  {previousMonthDebts.length ? (
                    <div>
                      <div className="flex items-center justify-between gap-2 bg-background/60 px-3.5 py-2.5 sm:px-4">
                        <p className="text-xs font-bold text-amber-300">Pendências de meses anteriores</p>
                        <span className="shrink-0 text-[11px] text-muted-foreground">{previousMonthDebts.length}</span>
                      </div>
                      {previousMonthDebts.map((item) => (
                        <div key={item.id}>
                          <p className="border-t border-border/60 px-3.5 pt-2.5 text-[11px] font-semibold text-muted-foreground sm:px-4">{competencyLabel(item.competency)}</p>
                          <PortalFinanceEntry item={item} />
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div>
                    <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-background/60 px-3.5 py-2.5 sm:px-4">
                      <p className="text-xs font-bold text-foreground">{financePeriodLabel} · Período atual</p>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{currentMonthDebts.length}</span>
                    </div>
                    {currentMonthDebts.length
                      ? currentMonthDebts.map((item) => <PortalFinanceEntry key={item.id} item={item} />)
                      : <p className="border-t border-border/70 px-3.5 py-4 text-xs text-muted-foreground">Nenhuma cobrança em aberto neste período.</p>}
                  </div>
                </div>
                {paidFinanceItems.length ? (
                  <details className="mt-3 overflow-hidden rounded-xl border border-border/70 bg-background/30">
                    <summary className="cursor-pointer px-3.5 py-3 text-xs font-semibold text-emerald-300">
                      Pagamentos deste período ({paidFinanceItems.length})
                    </summary>
                    {paidFinanceItems.map((item) => <PortalFinanceEntry key={item.id} item={item} />)}
                  </details>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {contractSummary.available && cycle.archived !== true ? (
          <section id="portal-contract" className="cycle-client-section order-9 mb-4 overflow-hidden rounded-2xl border border-border/70 bg-card/[0.78] sm:mb-6 sm:rounded-3xl">
            <button type="button" aria-expanded={contractVisible} onClick={() => setContractVisible((visible) => !visible)} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left sm:px-5 sm:py-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-next-purple/20 bg-next-purple/10 text-next-purple"><FileCheck2 className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <h2 className="text-base font-black sm:text-lg">Contrato</h2>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {contractSummary.accepted ? "Aceito" : "Aguardando aceite"}{contractSummary.accepted && contractSummary.acceptance?.acceptedAt ? ` · ${formatDateBR(String(contractSummary.acceptance.acceptedAt).slice(0, 10))}` : ""}
                  </p>
                </div>
              </div>
              <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${contractVisible ? "rotate-180" : ""}`} />
            </button>
            {contractVisible ? <div className="border-t border-border px-4 py-4 sm:px-5 sm:py-5">
            <p className="min-w-0 truncate font-mono text-xs text-muted-foreground">{contractSummary.number}</p>

            <div className={`mt-4 grid gap-2 ${contractSummary.accepted ? "grid-cols-2" : "grid-cols-3"}`}>
              <button
                type="button"
                onClick={() => void previewPortalContract()}
                disabled={Boolean(contractPdfBusy)}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background/50 px-2 text-xs font-bold text-foreground disabled:opacity-50"
              >
                {contractPdfBusy === "preview" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4 text-next-cyan" />}
                Prévia
              </button>
              <button
                type="button"
                onClick={() => void downloadPortalContract()}
                disabled={Boolean(contractPdfBusy)}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background/50 px-2 text-xs font-bold text-foreground disabled:opacity-50"
              >
                {contractPdfBusy === "download" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4 text-next-purple" />}
                Baixar
              </button>
              {!contractSummary.accepted ? (
                <button
                  type="button"
                  onClick={() => void openContractAcceptance()}
                  disabled={Boolean(contractPdfBusy)}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-2 text-xs font-black text-white disabled:opacity-50"
                >
                  {contractPdfBusy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                  Aceitar
                </button>
              ) : null}
            </div>

            {contractSummary.accepted && contractSummary.acceptance ? (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] px-3 py-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Aceito por <strong className="text-foreground">{contractSummary.acceptance.signerName}</strong>
                  {contractSummary.acceptance.acceptedAt ? ` em ${formatDateBR(String(contractSummary.acceptance.acceptedAt).slice(0, 10))}` : ""}.
                </p>
              </div>
            ) : null}

            {contractActionError && !contractModalOpen ? <p className="mt-3 text-xs text-red-300">{contractActionError}</p> : null}
            </div> : null}
          </section>
        ) : null}

        {globalMode ? (
          <section id="portal-more" className="order-10 mb-3 rounded-2xl border border-border/70 bg-card/[0.78] p-4 sm:mb-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-next-cyan">Sua conta</p>
                <h2 className="mt-1 text-base font-black">Portal do Cliente</h2>
                <p className="mt-1 text-xs text-muted-foreground">Instale o app, gerencie suas notificações ou encerre o acesso neste aparelho.</p>
              </div>
              <MoreHorizontal className="h-5 w-5 text-muted-foreground" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <ClientPortalInstallTip compact />
              {onPortalLogout ? (
                <button type="button" onClick={onPortalLogout} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-background/50 px-3 text-xs font-bold text-foreground">
                  <LogOut className="h-4 w-4 text-red-300" /> Sair deste aparelho
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        <footer className="order-10 flex flex-col items-center justify-center gap-3 py-7 text-center sm:py-9">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/60">Acompanhamento seguro · atualização automática</p>
          <img src={NEXT_OS_WORDMARK} alt="Next OS" className="h-6 w-auto object-contain opacity-90 sm:h-7" />
        </footer>
      </div>

      {globalMode ? (
        <nav className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.65rem)] z-[110] grid grid-cols-5 rounded-2xl border border-border/80 bg-card/95 p-1.5 shadow-2xl backdrop-blur-xl sm:hidden" aria-label="Navegação do Portal">
          {[
            { key: "home", label: "Início", icon: Home, target: "portal-home" },
            { key: "deliveries", label: "Entregas", icon: FileCheck2, target: "portal-deliverables" },
            { key: "agenda", label: "Agenda", icon: CalendarClock, target: "portal-agenda" },
            { key: "finance", label: "Financeiro", icon: WalletCards, target: "portal-finance" },
            { key: "more", label: "Mais", icon: MoreHorizontal, target: "portal-more" },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.key} type="button" onClick={() => scrollToPortalSection(item.target)} className="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[9px] font-bold text-muted-foreground transition active:bg-foreground/5 active:text-foreground">
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>
      ) : null}

      {contractModalOpen ? (
        <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="Aceite eletrônico do contrato">
          <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-300">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.2em] text-emerald-300">Aceite eletrônico</p>
                  <h2 className="mt-1 text-lg font-black">Aceitar contrato</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{contractSummary.number}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setContractModalOpen(false); setContractActionError(""); setContractPin(""); setContractConfirmed(false); }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground"
                aria-label="Fechar aceite do contrato"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <label className="block">
                <span className="text-xs font-bold text-foreground">Nome completo de quem está aceitando</span>
                <input
                  value={contractSignerName}
                  onChange={(event) => setContractSignerName(event.target.value)}
                  maxLength={240}
                  autoComplete="name"
                  className="mt-2 h-12 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-emerald-500/50"
                />
              </label>

              <label className="block">
                <span className="text-xs font-bold text-foreground">Confirme o PIN do portal</span>
                <input
                  value={contractPin}
                  onChange={(event) => setContractPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={4}
                  placeholder="••••"
                  className="mt-2 h-12 w-full rounded-xl border border-border bg-background px-3 text-center text-lg font-black tracking-[0.35em] text-foreground outline-none focus:border-emerald-500/50"
                />
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-background/40 p-3">
                <input
                  type="checkbox"
                  checked={contractConfirmed}
                  onChange={(event) => setContractConfirmed(event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
                />
                <span className="text-xs leading-relaxed text-muted-foreground">
                  {contractQuery.data?.term || "Declaro que li o contrato apresentado e concordo com seus termos."}
                </span>
              </label>

              {contractActionError ? <p role="alert" className="text-xs text-red-300">{contractActionError}</p> : null}

              <div className="grid grid-cols-[0.8fr_1.2fr] gap-2">
                <button
                  type="button"
                  disabled={contractAccepting}
                  onClick={() => { setContractModalOpen(false); setContractActionError(""); setContractPin(""); setContractConfirmed(false); }}
                  className="min-h-12 rounded-xl border border-border bg-background px-3 text-sm font-bold text-foreground disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={contractAccepting || contractSignerName.trim().length < 3 || contractPin.length !== 4 || !contractConfirmed}
                  onClick={() => void acceptPortalContract()}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 text-sm font-black text-white disabled:opacity-50"
                >
                  {contractAccepting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                  Confirmar aceite
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
