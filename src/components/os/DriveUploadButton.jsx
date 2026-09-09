import { useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { driveService } from "@/services/drive/drive.service";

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
}) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(/** @type {{ phase: string, percent: number, loaded?: number, total?: number }} */ ({ phase: "idle", percent: 0 }));
  const [uploadedFile, setUploadedFile] = useState(null);

  const handleFile = async (file) => {
    if (!file || uploading || disabled) return;
    if (file.size > 250 * 1024 * 1024) {
      toast.error("O arquivo deve ter no máximo 250 MB.");
      return;
    }
    setUploading(true);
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

  const unavailable = disabled || uploading || !clienteId || !cicloId || !target;
  const persistedFile = existingUrl ? { name: existingLabel, url: existingUrl, persisted: true } : null;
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

      {!uploading && !visibleFile ? (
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
              disabled={disabled || !clienteId || !cicloId || !target}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-foreground/80 transition hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <UploadCloud className="h-4 w-4" /> Substituir
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default DriveUploadButton;
