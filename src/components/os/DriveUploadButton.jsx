import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { driveService } from "@/services/drive/drive.service";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export function DriveUploadButton({
  clienteId,
  cicloId,
  pecaId,
  tarefaId,
  target,
  label = "Enviar arquivo para o Drive",
  disabled = false,
  existingUrl = "",
  existingLabel = "Arquivo vinculado",
  onUploaded,
  onRemoved,
}) {
  const inputRef = useRef(null);
  const checkedUrlRef = useRef("");
  const [uploading, setUploading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [linkCleared, setLinkCleared] = useState(false);
  const [progress, setProgress] = useState(/** @type {{ phase: string, percent: number, loaded?: number, total?: number }} */ ({ phase: "idle", percent: 0 }));
  const [uploadedFile, setUploadedFile] = useState(null);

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

  const handleFile = async (file) => {
    if (!file || uploading || disabled) return;
    if (file.size > 250 * 1024 * 1024) {
      toast.error("O arquivo deve ter no máximo 250 MB.");
      return;
    }
    setUploading(true);
    setLinkCleared(false);
    setUploadedFile(null);
    setProgress({ phase: "preparing", percent: 0 });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try {
      const result = await driveService.uploadFile({
        file, clienteId, cicloId, pecaId, tarefaId, target,
        onProgress: (next) => setProgress(next),
      });
      setUploadedFile({ name: result?.fileName || file.name, url: result?.webViewLink || "", replaced: Boolean(result?.previousFileTrashed) });
      setProgress({ phase: "done", percent: 100, loaded: file.size, total: file.size });
      if (result?.replacementWarning) toast.warning(result.replacementWarning);
      else toast.success(result?.previousFileTrashed ? "Arquivo substituído no Google Drive." : "Arquivo enviado ao Google Drive.");
      onUploaded?.(result);
    } catch (error) {
      setProgress({ phase: "error", percent: 0 });
      toast.error(error?.message || "Não foi possível enviar o arquivo ao Drive.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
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
      toast.success(result?.trashed ? "Arquivo removido e enviado para a lixeira do Drive." : "Arquivo desvinculado do entregável.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível remover o arquivo do entregável.");
    } finally {
      setRemoving(false);
    }
  };

  const unavailable = disabled || uploading || checking || !clienteId || !cicloId || !target;
  const persistedFile = existingUrl && !linkCleared ? { name: existingLabel, url: existingUrl, persisted: true } : null;
  const visibleFile = uploadedFile || persistedFile;

  const statusLabel = progress.phase === "preparing"
    ? "Preparando arquivo..."
    : progress.phase === "processing"
      ? "Finalizando no Google Drive..."
      : "Enviando arquivo";
  const showPercent = progress.phase === "uploading";

  return (
    <div className="w-full min-w-0">
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />

      {checking && existingUrl && !linkCleared ? (
        <div className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-secondary/50 px-3 text-sm text-muted-foreground" aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" /> Verificando arquivo no Drive...
        </div>
      ) : null}

      {!checking && !uploading && !visibleFile ? (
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

      {uploading ? (
        <div className="space-y-2 rounded-xl border border-next-cyan/20 bg-next-cyan/[0.05] p-3" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 font-medium text-next-cyan">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              <span className="truncate">{statusLabel}</span>
            </span>
            {showPercent ? <span className="shrink-0 tabular-nums text-muted-foreground">{progress.percent || 0}%</span> : null}
          </div>
          {showPercent ? (
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-next-cyan transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(0, Math.min(100, progress.percent || 0))}%` }}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {!uploading && visibleFile ? (
        <div className="space-y-3 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-3" aria-live="polite">
          <div className="flex min-w-0 items-start gap-2 text-emerald-400">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{uploadedFile?.replaced ? "Arquivo substituído" : uploadedFile ? "Arquivo enviado" : "Arquivo vinculado"}</p>
              <p className="mt-1 truncate text-xs text-foreground/70">{visibleFile.name}</p>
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
                <ExternalLink className="h-4 w-4" /> Abrir arquivo
              </a>
            ) : <span />}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={disabled || removing || !clienteId || !cicloId || !target}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-foreground/80 transition hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <UploadCloud className="h-4 w-4" /> Substituir
            </button>
            <button
              type="button"
              onClick={() => setRemoveDialogOpen(true)}
              disabled={disabled || removing || !pecaId}
              className="col-span-2 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-red-400/20 bg-red-400/[0.05] px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-400/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" /> Remover arquivo
            </button>
          </div>
        </div>
      ) : null}

      <AlertDialog open={removeDialogOpen} onOpenChange={setRemoveDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Remover arquivo final?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              O vínculo será removido do entregável. Se o arquivo tiver sido enviado pelo Next OS, ele também será movido para a lixeira do Google Drive.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing} className="border-border bg-secondary text-foreground">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleRemove()} disabled={removing} className="bg-red-500 text-white hover:bg-red-500/90">
              {removing ? "Removendo..." : "Remover arquivo"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default DriveUploadButton;
