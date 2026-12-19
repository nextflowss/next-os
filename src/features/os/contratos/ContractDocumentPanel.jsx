import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Eye, FileCheck2, FileClock, Loader2, RefreshCw, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { previewContractDocument } from "@/features/os/contratos/contractPdfTemplate";
import { contractDocumentService } from "@/services/contratos/contract-document.service";
import { useAuth } from "@/lib/AuthContext";
import { appParams } from "@/lib/app-params";
import { NativeContractVersionHistory } from "./NativeContractVersionHistory";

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

export function ContractDocumentPanel(props) {
  return appParams.nativeSession === true
    ? <NativeContractVersionHistory contractId={props.contractId} />
    : <LegacyContractDocumentPanel {...props} />;
}

function LegacyContractDocumentPanel({ contractId, closed = false, hasUnsavedChanges = false, beforeDocumentAction }) {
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

  const previewSaving = action === "save-preview";
  const issueSaving = action === "save-issue";
  const issueLabel = retryPending
    ? "Retomar emissão"
    : hasUnsavedChanges
      ? latest ? "Salvar e gerar nova versão" : "Salvar e emitir contrato"
      : latest ? "Gerar nova versão" : "Emitir contrato";

  return (
    <section className="overflow-hidden rounded-2xl border border-next-purple/20 bg-next-purple/[0.06]" aria-labelledby="contract-document-title">
      <div className="flex items-start justify-between gap-3 border-b border-next-purple/10 px-4 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-next-purple">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-next-purple/20 bg-next-purple/10">
              <FileCheck2 className="h-4 w-4" />
            </span>
            <div>
              <h3 id="contract-document-title" className="text-sm font-bold text-foreground">Documento contratual</h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {closed ? "Histórico preservado para consulta." : "Prévia, emissão e histórico em um único fluxo."}
              </p>
            </div>
          </div>
        </div>
        <button type="button" onClick={() => void loadVersions()} disabled={loading || Boolean(action)} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50" aria-label="Atualizar versões">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span className="max-sm:hidden">Atualizar</span>
        </button>
      </div>

      <div className="p-4">
        {!closed && canIssue ? (
          <div className={`mb-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${hasUnsavedChanges ? "border-amber-400/20 bg-amber-400/[0.07] text-amber-100" : "border-emerald-500/15 bg-emerald-500/[0.05] text-muted-foreground"}`}>
            {hasUnsavedChanges ? <Save className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />}
            <p>
              {hasUnsavedChanges
                ? "Há alterações não salvas. Ao gerar prévia ou nova versão, o Next salva o contrato primeiro para o PDF usar exatamente os dados da tela."
                : "Dados sincronizados. A próxima prévia ou emissão usará estes dados salvos."}
            </p>
          </div>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-2">
          {canIssue ? (
            <button type="button" onClick={() => void previewCurrent()} disabled={Boolean(action)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-secondary disabled:opacity-50">
              {previewSaving || action === "preview" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
              {previewSaving ? "Salvando alterações..." : action === "preview" ? "Gerando prévia..." : "Prévia atual"}
            </button>
          ) : null}
          {latest ? (
            <button type="button" onClick={() => void openVersion(latest)} disabled={Boolean(action)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-next-cyan/25 bg-next-cyan/[0.07] px-3 py-2 text-xs font-semibold text-next-cyan transition hover:bg-next-cyan/10 disabled:opacity-50">
              {action === latest.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileClock className="h-3.5 w-3.5" />}
              {action === latest.id ? "Abrindo versão..." : "Abrir versão emitida"}
            </button>
          ) : null}
          {canIssue ? (
            <button type="button" onClick={() => void issue()} disabled={Boolean(action)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-next-pink px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-next-pink/90 disabled:opacity-50 sm:col-span-2">
              {issueSaving || action === "issue" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="h-3.5 w-3.5" />}
              {issueSaving ? "Salvando alterações..." : action === "issue" ? "Gerando versão..." : issueLabel}
            </button>
          ) : null}
        </div>

        {missingFields.length > 0 ? (
          <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200" role="alert">
            <p className="flex items-center gap-2 font-bold"><TriangleAlert className="h-4 w-4" /> Não é possível gerar o contrato ainda.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {missingFields.map((field) => <li key={field}>{field}</li>)}
            </ul>
          </div>
        ) : null}

        <div className="mt-4 border-t border-border/70 pt-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Histórico de versões</p>
          {loading ? (
            <div className="space-y-2" aria-label="Carregando versões">
              <div className="h-14 animate-pulse rounded-xl border border-border bg-card/60" />
              <div className="h-14 animate-pulse rounded-xl border border-border bg-card/40" />
            </div>
          ) : documents.length > 0 ? (
            <div className="space-y-2">
              {documents.slice(0, 5).map((document, index) => (
                <button key={document.id} type="button" onClick={() => void openVersion(document)} disabled={Boolean(action) || document.integrity_status === "invalid"} className="group flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-left transition hover:border-next-purple/25 hover:bg-secondary/70 disabled:opacity-50">
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {document.tipo_documento === "consolidado" ? `Consolidado · ${document.contratos_ids?.length || 0} contratos` : `Versão ${shortVersion(document.document_version)}`}
                      </span>
                      {index === 0 && document.status_documento === "emitido" ? <span className="rounded-full bg-next-purple/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-next-purple">Atual</span> : null}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">{formatDateTime(document.generated_at)} · {document.generated_by_name || "Responsável não identificado"}</span>
                  </span>
                  <span className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-wide ${document.integrity_status === "invalid" ? "border-red-400/20 bg-red-400/10 text-red-300" : document.status_documento === "emitido" ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300" : "border-border bg-secondary text-muted-foreground"}`}>
                    {document.integrity_status === "invalid" ? "Integridade inválida" : statusLabel(document.status_documento)}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">Nenhuma versão emitida. Use “Prévia atual” para conferir antes da primeira emissão.</p>
          )}
        </div>
      </div>
    </section>
  );
}
