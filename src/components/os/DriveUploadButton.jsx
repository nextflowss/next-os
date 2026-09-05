import { useRef, useState } from "react";
import { Loader2, UploadCloud } from "lucide-react";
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

  const handleFile = async (file) => {
    if (!file || uploading || disabled) return;
    if (file.size > 250 * 1024 * 1024) {
      toast.error("O arquivo deve ter no máximo 250 MB.");
      return;
    }
    setUploading(true);
    try {
      const result = await driveService.uploadFile({ file, clienteId, cicloId, pecaId, tarefaId, target });
      toast.success("Arquivo enviado ao Google Drive.");
      onUploaded?.(result);
    } catch (error) {
      toast.error(error?.message || "Não foi possível enviar o arquivo ao Drive.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const unavailable = disabled || uploading || !clienteId || !cicloId || !target;

  return (
    <>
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
        className="inline-flex items-center justify-center gap-2 rounded-xl border border-next-cyan/25 bg-next-cyan/10 px-3.5 py-2.5 text-xs font-semibold text-next-cyan transition hover:bg-next-cyan/15 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
        {uploading ? "Enviando para o Drive..." : label}
      </button>
    </>
  );
}

export default DriveUploadButton;
