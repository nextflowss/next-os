import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Eye, FileCheck2, FileClock, Loader2, RefreshCw, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { previewContractDocument } from "@/features/os/contratos/contractPdfTemplate";
import { contractDocumentService } from "@/services/contratos/contract-document.service";
import { useAuth } from "@/lib/AuthContext";

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function shortVersion(value) {
  return String(value || "").replace(/^issue-/, "").slice(0, 8) || "sem ID";
}

function statusLabel(status) {
  return {
    emitido: "Emitido",
    substituido: "Substituído",
    rascunho: "Rascunho",
    cancelado: "Cancelado",
  }[status] || status || "Documento";
}

function missingFieldsFrom(error) {
  const fields = error?.details?.missingFields;
  return Array.isArray(fields) ? fields.map(String) : [];
}

function friendlyContractError(error, fallback) {
  const status = Number(error?.status);
  const code = String(error?.code || "");
  if (status === 401 || status === 403 || ["UNAUTHENTICATED", "FORBIDDEN"].includes(code)) {
    return "Acesso negado.";
  }
  if (
    status >= 500
    || [
      "FUNCTION_NOT_FOUND", "FUNCTION_NOT_DEPLOYED", "FUNCTION_NOT_REGISTERED",
      "BASE44_FUNCTION_NOT_FOUND", "FUNCTION_UNAVAILABLE",
    ].includes(code)
  ) {
    return "A geração do contrato está temporariamente indisponível. Tente novamente em instantes.";
  }
  return error?.message || fallback;
}

export function ContractDocumentPanel({ contractId, closed = false, hasUnsavedChanges = false, beforeDocumentAction }) {
  const { canPerform, isAdmin } = useAuth();
  const canRead = canPerform("read", "ContratoDocumento");
  const canIssue = !closed && isAdmin && canPerform("create", "ContratoDocumento");
  const [documents, setDocuments] = useState([]);
  const [missingFields, setMissingFields] = useState([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState("");
  const issueAttemptRef = useRef("");
  const [retryPending, setRetryPending] = useState(false);

  const loadVersions = useCallback(async () => {
    if (!contractId || !canRead) return;
    setLoading(true);
    try {
      setDocuments(await contractDocumentService.listVersions(contractId));
    } catch (error) {
      toast.error(friendlyContractError(error, "Não foi possível carregar as versões do contrato."));
    } finally {
      setLoading(false);
    }
  }, [canRead, contractId]);

  useEffect(() => {
    void loadVersions();
  }, [loadVersions]);

  const latest = useMemo(() => documents[0] || null, [documents]);

  const showBlocked = (error) => {
    const fields = missingFieldsFrom(error);
    setMissingFields(fields);
    toast.error(fields.length > 0
      ? "Não é possível gerar o contrato ainda."
      : friendlyContractError(error, "Não foi possível gerar o contrato."));
  };

  const prepareCurrentAction = async (kind) => {
    if (!hasUnsavedChanges || typeof beforeDocumentAction !== "function") return true;
    setAction(`save-${kind}`);
    const ready = await beforeDocumentAction();
    if (!ready) {
      setAction("");
      return false;
    }
    return true;
  };

  const openSnapshot = async (snapshot, documentId = "") => {
    setMissingFields([]);
    await previewContractDocument(snapshot, {
      onDownload: documentId ? () => contractDocumentService.recordDownload(contractId, documentId) : undefined,
    });
  };

  const previewCurrent = async () => {
    setMissingFields([]);
    try {
      if (!(await prepareCurrentAction("preview"))) return;
      setAction("preview");
      const result = await contractDocumentService.preview(contractId);
      if (result?.warnings?.length) toast.warning(result.warnings[0]);
      await openSnapshot(result?.snapshot);
    } catch (error) {
      showBlocked(error);
    } finally {
      setAction("");
    }
  };

  const issue = async () => {
    const pendingText = hasUnsavedChanges ? " As alterações do formulário serão salvas antes da emissão." : "";
    const message = latest
      ? `Gerar uma nova versão emitida? A versão anterior continuará reproduzível e será marcada como substituída.${pendingText}`
      : `Emitir este contrato? Os dados atuais serão fixados em um snapshot versionado.${pendingText}`;
    if (!window.confirm(message)) return;
    try {
      if (!(await prepareCurrentAction("issue"))) return;
      setAction("issue");
      const storageKey = `nextos:contract-issue:${contractId}`;
      issueAttemptRef.current ||= globalThis.sessionStorage?.getItem(storageKey)
        || globalThis.crypto?.randomUUID?.()
        || `attempt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      globalThis.sessionStorage?.setItem(storageKey, issueAttemptRef.current);
      const result = await contractDocumentService.issue(contractId, issueAttemptRef.current);
      const document = result?.document;
      await loadVersions();
      if (!result?.emissionCompleted) {
        setRetryPending(true);
        toast.warning(result?.warnings?.join(" ") || "A emissão ficou pendente. Tente novamente para retomá-la.");
        return;
      }
      issueAttemptRef.current = "";
      globalThis.sessionStorage?.removeItem(storageKey);
      setRetryPending(false);
      if (result?.warnings?.length) toast.warning(result.warnings.join(" "));
      else toast.success(latest ? "Nova versão do contrato emitida." : "Contrato emitido com sucesso.");
      await openSnapshot(document, document.id);
    } catch (error) {
      showBlocked(error);
    } finally {
      setAction("");
    }
  };

  if (!canRead) return null;

  const openVersion = async (document) => {
    setAction(document.id);
    try {
      const snapshot = await contractDocumentService.getVersion(contractId, document.id);
      await openSnapshot(snapshot, document.id);
    } catch (error) {
      toast.error(friendlyContractError(error, "Não foi possível visualizar esta versão."));
    } finally {
      setAction("");
    }
  };

  return (
    <section className="rounded-2xl border border-next-purple/20 bg-next-purple/5 p-4" aria-labelledby="contract-document-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-next-purple">
            <FileCheck2 className="h-4 w-4" />
            <h3 id="contract-document-title" className="text-sm font-bold">Documento contratual</h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{closed ? "Contrato encerrado: histórico documental preservado para consulta." : "Template determinístico, snapshot versionado e PDF reproduzível."}</p>
        </div>
        <button type="button" onClick={() => void loadVersions()} disabled={loading || Boolean(action)} className="rounded-lg border border-border bg-card p-2 text-muted-foreground hover:text-foreground disabled:opacity-50" aria-label="Atualizar versões">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {canIssue ? <button type="button" onClick={() => void previewCurrent()} disabled={Boolean(action)} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground disabled:opacity-50">
          {action === "preview" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
          Gerar prévia
        </button> : null}
        {latest ? (
          <button type="button" onClick={() => void openVersion(latest)} disabled={Boolean(action)} className="inline-flex items-center gap-2 rounded-xl border border-next-cyan/30 bg-next-cyan/10 px-3 py-2 text-xs font-semibold text-next-cyan disabled:opacity-50">
            {action === latest.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileClock className="h-3.5 w-3.5" />}
            Visualizar contrato
          </button>
        ) : null}
        {canIssue ? <button type="button" onClick={() => void issue()} disabled={Boolean(action)} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
          {action === "issue" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="h-3.5 w-3.5" />}
          {retryPending ? "Retomar emissão" : latest ? "Gerar nova versão" : "Emitir contrato"}
        </button> : null}
      </div>

      {missingFields.length > 0 ? (
        <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200" role="alert">
          <p className="flex items-center gap-2 font-bold"><TriangleAlert className="h-4 w-4" /> Não é possível gerar o contrato ainda.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {missingFields.map((field) => <li key={field}>{field}</li>)}
          </ul>
        </div>
      ) : null}

      {loading ? <p className="mt-4 text-xs text-muted-foreground">Carregando versões...</p> : documents.length > 0 ? (
        <div className="mt-4 space-y-2">
          {documents.slice(0, 5).map((document) => (
            <button key={document.id} type="button" onClick={() => void openVersion(document)} disabled={Boolean(action) || document.integrity_status === "invalid"} className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2 text-left disabled:opacity-50">
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold text-foreground">{document.tipo_documento === "consolidado" ? `Consolidado · ${document.contratos_ids?.length || 0} contratos` : `Versão ${document.document_version}`}</span>
                <span className="block text-[10px] text-muted-foreground">{formatDateTime(document.generated_at)} · {document.generated_by_name || "Responsável não identificado"}</span>
              </span>
              <span className="flex-shrink-0 text-[10px] uppercase tracking-wide text-next-purple">{document.integrity_status === "invalid" ? "integridade inválida" : document.status_documento} · {document.template_version}</span>
            </button>
          ))}
        </div>
      ) : <p className="mt-4 text-xs text-muted-foreground">Nenhuma versão emitida. A prévia usa os dados atuais sem criar histórico.</p>}
    </section>
  );
}
