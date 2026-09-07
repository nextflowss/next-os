import { useRef, useState } from "react";
import { CheckCircle2, Loader2, UploadCloud } from "lucide-react";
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
    setProgress({ phase: "uploading", percent: 0 });
    try {
      const result = await driveService.uploadFile({
        file, clienteId, cicloId, pecaId, tarefaId, target,
        onProgress: (next) => setProgress(next),
      });
      setUploadedFile({ name: result?.fileName || file.name, url: result?.webViewLink || "" });
      setProgress({ phase: "done", percent: 100, loaded: file.size, total: file.size });
      toast.success("Arquivo enviado ao Google Drive.");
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

  const showProgress = uploading || progress.phase === "done";
  const statusLabel = progress.phase === "processing"
    ? "Finalizando no Google Drive..."
    : progress.phase === "done"
      ? "Arquivo enviado"
      : `Enviando ${progress.percent || 0}%`;

  return (
    <div className="min-w-0 flex-1">
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={unavailable}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-next-cyan/25 bg-next-cyan/10 px-3.5 py-2.5 text-xs font-semibold text-next-cyan transition hover:bg-next-cyan/15 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
      >
        {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : uploadedFile ? <CheckCircle2 className="h-4 w-4" /> : <UploadCloud className="h-4 w-4" />}
        {uploading ? "Enviando para o Drive..." : label}
      </button>

      {showProgress ? (
        <div className="mt-3 space-y-2" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className={progress.phase === "done" ? "font-semibold text-emerald-400" : "font-medium text-next-cyan"}>{statusLabel}</span>
            <span className="tabular-nums text-muted-foreground">{progress.percent || 0}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-next-cyan transition-[width] duration-200 ease-out"
              style={{ width: `${Math.max(0, Math.min(100, progress.percent || 0))}%` }}
            />
          </div>
          {uploadedFile ? (
            <div className="flex min-w-0 items-center gap-2 text-xs text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="min-w-0 truncate">{uploadedFile.name}</span>
              {uploadedFile.url ? <a href={uploadedFile.url} target="_blank" rel="noreferrer" className="shrink-0 font-semibold underline underline-offset-2">Abrir</a> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default DriveUploadButton;
