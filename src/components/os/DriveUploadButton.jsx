import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2, ExternalLink, Loader2, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { driveService } from "@/services/drive/drive.service";
import { captureOperationalError } from "@/services/diagnostics/diagnostic-events.service";
import { useAuth } from "@/lib/AuthContext";
import { getCurrentAccessProfile } from "@/security/access-session";
import { beginTrackedUpload, failTrackedUpload, finishTrackedUpload, getUploadSnapshot, getTrackedUpload, isActiveUpload, makeUploadKey, makeUploadScope, progressTrackedUpload, subscribeUploadRegistry } from "@/services/drive/upload-registry";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export function DriveUploadButton({
  clienteId,
  cicloId,
  projetoId,
  pecaId,
  tarefaId,
  target,
  label = "Enviar arquivo para o Drive",
  displayName = "",
  disabled = false,
  multiple = false,
  existingUrl = "",
  existingLabel = "Arquivo vinculado",
  onUploaded,
  onRemoved,
}) {
  const { user, empresaId } = useAuth();
  const scope = makeUploadScope(user?.id, empresaId);
  const uploadKey = makeUploadKey({ scope, clienteId, cicloId, projetoId, pecaId, tarefaId, target });
  const allJobs = useSyncExternalStore(subscribeUploadRegistry, getUploadSnapshot, getUploadSnapshot);
  const trackedJob = allJobs.find((job) => job.key === uploadKey && job.scope === scope) || null;
  const trackedUploading = isActiveUpload(trackedJob);
  // O upload pertence ao tenant que o iniciou. Sua confirmacao no backend
  // nao pode atualizar o cache da empresa que o usuario abriu depois.
  const mayRefreshOriginView = () => !scope || getCurrentAccessProfile()?.empresa_id === empresaId;
  const inputRef = useRef(null);
  const checkedUrlRef = useRef("");
  const orphanRecoveryKeyRef = useRef("");
  const uploadAttemptRef = useRef(0);
  const uploadPhaseRef = useRef("idle");
  const pendingRecoveryRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [linkCleared, setLinkCleared] = useState(false);
  const [progress, setProgress] = useState(/** @type {{ phase: string, percent: number, loaded?: number, total?: number }} */ ({ phase: "idle", percent: 0 }));
  const [uploadedFile, setUploadedFile] = useState(null);
  const [recoveryAvailable, setRecoveryAvailable] = useState(false);

  useEffect(() => {
    if (!existingUrl || !pecaId) {
      checkedUrlRef.current = "";
      setLinkCleared(false);
      return;
    }
    if (checkedUrlRef.current === existingUrl) return;
    checkedUrlRef.current = existingUrl;
    setLinkCleared(false);
    setChecking(true);
    void driveService.reconcileLinkedFile({ pecaId })
      .then((result) => {
        if (result?.cleared || result?.linked === false) {
          setUploadedFile(null);
          setLinkCleared(true);
          onRemoved?.(result);
          if (result?.state === "trashed") toast.info("O arquivo estava na lixeira do Drive e foi desvinculado do entregável.");
          else if (result?.state === "missing") toast.info("O arquivo não existe mais no Drive e o vínculo foi removido.");
        }
      })
      .catch(() => {
        // Falha temporária do Google não remove um vínculo válido do Next OS.
      })
      .finally(() => setChecking(false));
  }, [existingUrl, pecaId, onRemoved]);

  useEffect(() => {
    const finalTarget = ["deliverables", "deliverables_flyer", "deliverables_video", "project_deliverables"].includes(String(target || ""));
    if (!pecaId || !clienteId || (!cicloId && !projetoId) || existingUrl || uploading || trackedUploading || checking || !finalTarget) return;
    const key = [pecaId, target, cicloId || projetoId].join(":");
    if (orphanRecoveryKeyRef.current === key) return;
    orphanRecoveryKeyRef.current = key;
    setChecking(true);
    void driveService.recoverPieceFinal({ clienteId, cicloId, projetoId, pecaId, tarefaId, target })
      .then(async (result) => {
        if (!result?.webViewLink) return;
        if (mayRefreshOriginView()) await onUploaded?.(result);
        if (getTrackedUpload(uploadKey)?.phase === "interrupted") finishTrackedUpload(uploadKey, result);
        setUploadedFile({
          name: result?.fileName || existingLabel || "Arquivo final",
          url: result.webViewLink,
          replaced: false,
          fileCount: Number(result?.fileCount || 1),
          itemKind: result?.itemKind || "file",
        });
        toast.info("Arquivo já enviado ao Drive foi recuperado e vinculado ao entregável.");
      })
      .catch(() => {
        // Recuperação automática é uma consulta passiva: Google desconectado ou
        // falha de rede não deve gerar avisos ao abrir cada entregável.
        // Uma tentativa explícita de upload continuará exibindo o erro.
      })
      .finally(() => setChecking(false));
  }, [clienteId, cicloId, projetoId, pecaId, tarefaId, target, existingUrl, uploading, trackedUploading, checking, onUploaded, existingLabel, uploadKey]);

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((file) => file instanceof File && file.size > 0);
    if (!files.length || uploading || trackedUploading || disabled) return;
    if (!multiple && files.length > 1) {
      toast.error("Selecione apenas um arquivo para este entregável.");
      return;
    }
    if (multiple && files.some((file) => file.size > 250 * 1024 * 1024)) {
      toast.error("No envio múltiplo, cada arquivo deve ter no máximo 250 MB.");
      return;
    }
    if (!multiple && files.some((file) => file.size > 5 * 1024 * 1024 * 1024 * 1024)) {
      toast.error("O arquivo deve ter no máximo 5 TB.");
      return;
    }
    if (scope && !beginTrackedUpload({ key: uploadKey, scope, label: displayName || label, fileName: files[0].name, pecaId, tarefaId })) return;
    uploadAttemptRef.current += 1;
    uploadPhaseRef.current = "preparing";
    const onUploadProgress = (next) => {
      uploadPhaseRef.current = next?.phase || "uploading";
      setProgress(next);
      if (scope) progressTrackedUpload(uploadKey, next);
    };
    setUploading(true);
    setLinkCleared(false);
    setUploadedFile(null);
    setProgress({ phase: "preparing", percent: 0 });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const totalBytes = files.reduce((total, file) => total + file.size, 0);
    let result = null;
    try {
      const previous = pendingRecoveryRef.current;
      const sameFile = previous && !multiple && !existingUrl
        && previous.pecaId === pecaId && previous.target === target
        && previous.clienteId === clienteId && previous.cicloId === cicloId
        && previous.projetoId === projetoId
        && previous.name === files[0].name && previous.size === files[0].size
        && previous.lastModified === files[0].lastModified
        && Date.now() - previous.createdAt < 30 * 60 * 1000;
      if (sameFile) {
        onUploadProgress({ phase: "recovering", percent: 99 });
        try {
          const recovered = await driveService.recoverResumableUpload({
            clienteId, cicloId, projetoId, pecaId, tarefaId, target,
            uploadId: previous.uploadId,
          });
          if (recovered?.webViewLink) result = recovered;
        } catch {
          // Se a primeira tentativa nao chegou ao Drive, faz um novo envio.
          // Nunca busca por nome: recuperacao exige o mesmo uploadId.
        }
      }
      if (!result) {
        result = multiple
          ? await driveService.uploadFiles({ files, bundle: true, clienteId, cicloId, projetoId, pecaId, tarefaId, target, onProgress: onUploadProgress })
          : await driveService.uploadFile({ file: files[0], clienteId, cicloId, projetoId, pecaId, tarefaId, target, onProgress: onUploadProgress });
      }
    } catch (error) {
      const transportStatus = Number(error?.status ?? error?.response?.status ?? 0);
      const uncertain = transportStatus === 0 || [408, 429, 500, 502, 503, 504].includes(transportStatus);
      if (!multiple && !existingUrl && pecaId && uncertain
        && ["transferencia", "finalize_resumable", "recuperacao"].includes(String(error?.nextosUploadStage || ""))
        && error?.nextosUploadId) {
        pendingRecoveryRef.current = {
          uploadId: error.nextosUploadId, pecaId, target, clienteId, cicloId, projetoId,
          name: files[0].name, size: files[0].size,
          lastModified: files[0].lastModified, createdAt: Date.now(),
        };
        setRecoveryAvailable(true);
      }
      // O servico de upload registra esta falha uma unica vez e preserva
      // o mesmo identificador do backend. Aqui mostramos apenas a referencia.
      const correlation = error?.correlation_id || error?.nextosUploadId || "";
      setProgress({ phase: "error", percent: 0 });
      if (scope) failTrackedUpload(uploadKey, error?.message || "Falha no envio ao Drive");
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
      toast.error(error?.message || "O arquivo pode ter sido enviado ao Drive, mas o Next não conseguiu confirmar o vínculo com o entregável.", {
        description: correlation ? `Ocorrência ${correlation.slice(0, 12)} · Configurações > Central de Eventos` : undefined,
      });
      return;
    }

    pendingRecoveryRef.current = null;
    setRecoveryAvailable(false);
    setUploadedFile({ name: result?.fileName || (multiple ? `${files.length} arquivos` : files[0].name), url: result?.webViewLink || "", replaced: Boolean(result?.previousFileTrashed), fileCount: Number(result?.fileCount || files.length), itemKind: result?.itemKind || "file" });
    setProgress({ phase: "done", percent: 100, loaded: totalBytes, total: totalBytes });
    setUploading(false);
    if (inputRef.current) inputRef.current.value = "";

    try {
      if (mayRefreshOriginView()) await onUploaded?.(result);
    } catch (error) {
      captureOperationalError(error, {
        modulo: "entregaveis", operacao: "vincular_arquivo", etapa: "confirmar_vinculo",
        referencia_tipo: pecaId ? "PecaConteudo" : "Tarefa",
        referencia_id: pecaId || tarefaId || "-",
        contexto: { attempt: uploadAttemptRef.current, fileCount: files.length },
      });
      if (scope) finishTrackedUpload(uploadKey, result, "Arquivo no Drive; confira a sincronização do entregável.");
      toast.warning(error?.message
        ? `Arquivo enviado ao Drive, mas a tela não conseguiu concluir a atualização: ${error.message}`
        : "Arquivo enviado ao Drive, mas a tela não conseguiu concluir a atualização. Reabra o entregável para sincronizar.");
      return;
    }

    if (scope) finishTrackedUpload(uploadKey, result, result?.replacementWarning || "");
    if (result?.replacementWarning) toast.warning(result.replacementWarning);
    else toast.success(result?.previousFileTrashed ? "Entregável substituído no Google Drive." : multiple ? "Arquivos do entregável enviados ao Google Drive." : "Arquivo enviado ao Google Drive.");
  };

  const handleVerifyPreviousUpload = async () => {
    const pending = pendingRecoveryRef.current;
    if (!pending || uploading || !pecaId || pending.pecaId !== pecaId || pending.target !== target) return;
    setUploading(true);
    setProgress({ phase: "recovering", percent: 99 });
    try {
      // Busca somente o ID da tentativa anterior; nunca faz upload duplicado.
      const result = await driveService.recoverResumableUpload({
        clienteId: pending.clienteId, cicloId: pending.cicloId,
        projetoId: pending.projetoId, pecaId: pending.pecaId,
        tarefaId, target: pending.target, uploadId: pending.uploadId,
      });
      if (!result?.webViewLink) throw new Error("O Google Drive ainda não confirmou o arquivo.");
      if (mayRefreshOriginView()) await onUploaded?.(result);
      setUploadedFile({
        name: result?.fileName || pending.name, url: result.webViewLink,
        replaced: Boolean(result.previousFileTrashed), fileCount: 1, itemKind: "file",
      });
      pendingRecoveryRef.current = null;
      setRecoveryAvailable(false);
      setProgress({ phase: "done", percent: 100 });
      if (scope) finishTrackedUpload(uploadKey, result);
      toast.success("Arquivo anterior confirmado e vinculado ao entregável.");
    } catch (error) {
      setProgress({ phase: "error", percent: 0 });
      toast.warning(error?.code === "DRIVE_UPLOAD_RECOVERY_PENDING"
        ? "O Google ainda não confirmou a tentativa anterior. Aguarde um pouco e verifique novamente."
        : "Não foi possível verificar o envio anterior. O arquivo não foi reenviado; tente verificar novamente ou selecione o mesmo arquivo.");
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!pecaId || removing) return;
    setRemoving(true);
    try {
      const result = await driveService.removeLinkedFile({ pecaId });
      setUploadedFile(null);
      setLinkCleared(true);
      setRemoveDialogOpen(false);
      onRemoved?.(result);
      toast.success(result?.trashed ? "Entrega removida e enviada para a lixeira do Drive." : "Entrega desvinculada do entregável.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível remover o arquivo do entregável.");
    } finally {
      setRemoving(false);
    }
  };

  const effectiveUploading = uploading || trackedUploading;
  const shownProgress = trackedUploading ? trackedJob : progress;
  const unavailable = disabled || effectiveUploading || checking || !clienteId || (!cicloId && !projetoId) || !target;
  const persistedFile = existingUrl && !linkCleared ? { name: existingLabel, url: existingUrl, persisted: true } : null;
  const confirmedTrackedFile = trackedJob?.phase === "done" && trackedJob?.url
    ? { name: trackedJob.fileName, url: trackedJob.url } : null;
  const visibleFile = uploadedFile || persistedFile || confirmedTrackedFile;

  const statusLabel = shownProgress.phase === "preparing"
    ? "Preparando arquivo..."
    : shownProgress.phase === "recovering"
      ? "Confirmando arquivo já enviado..."
      : shownProgress.phase === "processing"
        ? "Finalizando no Google Drive..."
        : "Enviando arquivo";
  const showPercent = shownProgress.phase === "uploading";

  return (
    <div className="w-full min-w-0">
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        multiple={multiple}
        onChange={(event) => void handleFiles(event.target.files)}
      />

      {checking && existingUrl && !linkCleared ? (
        <div className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-secondary/50 px-3 text-sm text-muted-foreground" aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" /> Verificando arquivo no Drive...
        </div>
      ) : null}

      {!effectiveUploading && !visibleFile && recoveryAvailable ? (
        <div className="mb-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3">
          <p className="mb-2 text-xs leading-5 text-amber-200">O envio anterior pode ter chegado ao Drive. Verifique antes de enviar novamente para evitar arquivos duplicados.</p>
          <button type="button" onClick={() => void handleVerifyPreviousUpload()} disabled={checking || disabled}
            className="min-h-10 w-full rounded-lg border border-amber-400/35 px-3 text-xs font-semibold text-amber-200 disabled:opacity-40">
            Verificar envio anterior no Drive
          </button>
        </div>
      ) : null}
      {!checking && !effectiveUploading && !visibleFile ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={unavailable}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-next-cyan/25 bg-next-cyan/10 px-3.5 py-2.5 text-sm font-semibold text-next-cyan transition hover:bg-next-cyan/15 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <UploadCloud className="h-4 w-4" />
          {label}
        </button>
      ) : null}

      {effectiveUploading ? (
        <div className="space-y-2 rounded-xl border border-next-cyan/20 bg-next-cyan/[0.05] p-3" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 font-medium text-next-cyan">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              <span className="truncate">{statusLabel}</span>
            </span>
            {showPercent ? <span className="shrink-0 tabular-nums text-muted-foreground">{shownProgress.percent || 0}%</span> : null}
          </div>
          {showPercent ? (
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-next-cyan transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(0, Math.min(100, shownProgress.percent || 0))}%` }}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {!effectiveUploading && visibleFile ? (
        <div className="space-y-3 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-3" aria-live="polite">
          <div className="flex min-w-0 items-start gap-2 text-emerald-400">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{uploadedFile?.replaced ? "Entregável substituído" : uploadedFile ? "Entregável enviado" : "Entregável vinculado"}</p>
              <p className="mt-1 truncate text-xs text-foreground/70">{visibleFile.name}{uploadedFile?.fileCount > 1 ? ` · ${uploadedFile.fileCount} arquivos` : ""}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {visibleFile.url ? (
              <a
                href={visibleFile.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-400/15"
              >
                <ExternalLink className="h-4 w-4" /> Abrir entregável
              </a>
            ) : <span />}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={disabled || removing || !clienteId || (!cicloId && !projetoId) || !target}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs font-semibold text-foreground/80 transition hover:bg-secondary/60 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.07]"
            >
              <UploadCloud className="h-4 w-4" /> Substituir
            </button>
            <button
              type="button"
              onClick={() => setRemoveDialogOpen(true)}
              disabled={disabled || removing || !pecaId}
              className="col-span-2 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-red-400/20 bg-red-400/[0.05] px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-400/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" /> Remover entrega
            </button>
          </div>
        </div>
      ) : null}

      <AlertDialog open={removeDialogOpen} onOpenChange={setRemoveDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Remover entrega final?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              O vínculo será removido do entregável. Se o item tiver sido enviado pelo Next OS, o arquivo ou a pasta inteira do entregável também será movido para a lixeira do Google Drive.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing} className="border-border bg-secondary text-foreground">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleRemove()} disabled={removing} className="bg-red-500 text-white hover:bg-red-500/90">
              {removing ? "Removendo..." : "Remover entrega"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default DriveUploadButton;
