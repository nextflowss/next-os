import { Download, FileText, Loader2, X } from "lucide-react";

export function PdfPreviewDialog({ status, objectUrl, title, onDownload, onClose }) {
  const preparing = status === "preparing";

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-2 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={preparing ? "Preparando prévia do PDF" : `Prévia do PDF ${title}`}
      data-pdf-preview-dialog
      onMouseDown={(event) => {
        if (!preparing && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl sm:h-[92dvh]">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 flex-shrink-0 text-next-pink" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-foreground">{preparing ? "Preparando prévia..." : title}</h2>
              {!preparing && <p className="text-[10px] text-muted-foreground">Confira o arquivo real antes de baixar.</p>}
            </div>
          </div>
          {!preparing && (
            <button type="button" onClick={onClose} aria-label="Fechar prévia" className="rounded-lg border border-border bg-secondary p-2 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 bg-foreground/5 p-2 sm:p-3">
          {preparing ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-next-pink" />
              <p className="text-sm font-semibold text-foreground">Preparando prévia...</p>
              <p className="text-xs text-muted-foreground">Aguarde enquanto o PDF é paginado.</p>
            </div>
          ) : (
            <object
              data={objectUrl}
              type="application/pdf"
              aria-label={`Documento PDF: ${title}`}
              className="h-full min-h-[20rem] w-full rounded-xl bg-white"
            >
              <div className="flex h-full min-h-[20rem] flex-col items-center justify-center gap-2 rounded-xl bg-card p-6 text-center" data-pdf-inline-fallback>
                <p className="text-sm font-semibold text-foreground">Não foi possível exibir a prévia, mas o arquivo está pronto para baixar.</p>
                <p className="text-xs text-muted-foreground">Use o botão “Baixar PDF” abaixo.</p>
              </div>
            </object>
          )}
        </div>

        {!preparing && (
          <div className="flex flex-col-reverse gap-2 border-t border-border px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
            <button type="button" onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground">
              Fechar
            </button>
            <button type="button" onClick={onDownload} className="flex items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90">
              <Download className="h-4 w-4" /> Baixar PDF
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default PdfPreviewDialog;
