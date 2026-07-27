import { useState } from "react";
import { Check, Clipboard, ExternalLink, FolderOpen, Loader2 } from "lucide-react";

export function DriveFolderLink({
  url,
  label = "Pasta no Google Drive",
  description,
  loading = false,
  emptyMessage = "Estrutura do Drive não configurada.",
  onCreate,
  createLabel = "Criar estrutura",
}) {
  const [copied, setCopied] = useState(false);

  const copyLink = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="rounded-xl border border-border bg-secondary/60 p-3" data-drive-folder-link>
      <div className="flex items-start gap-2">
        <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-next-pink" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-foreground">{label}</p>
          {url ? (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="mt-1 block select-text break-all text-xs text-next-cyan underline-offset-2 hover:underline"
            >
              {url}
            </a>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">{emptyMessage}</p>
          )}
          {description ? <p className="mt-1 text-[11px] text-muted-foreground">{description}</p> : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {url ? (
          <>
            <button
              type="button"
              onClick={() => void copyLink()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:border-foreground/30"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-green-400" /> : <Clipboard className="h-3.5 w-3.5" />}
              {copied ? "Copiado" : "Copiar link"}
            </button>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-next-pink px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-next-pink/90"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Abrir no Drive
            </a>
          </>
        ) : null}
        {onCreate ? (
          <button
            type="button"
            onClick={onCreate}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:border-next-pink/30 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
            {loading ? "Sincronizando..." : createLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default DriveFolderLink;
