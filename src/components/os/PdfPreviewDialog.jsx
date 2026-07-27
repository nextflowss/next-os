import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, ExternalLink, FileText, FolderPlus, Loader2, Save, X } from "lucide-react";

function DriveSaveControls({ blob, driveSave }) {
  const [selectedCycleId, setSelectedCycleId] = useState(driveSave?.cycleId || "");
  const [cycleOverrides, setCycleOverrides] = useState({});
  const [saving, setSaving] = useState(false);
  const [ensuring, setEnsuring] = useState(false);
  const [savedUrl, setSavedUrl] = useState(driveSave?.existingUrl || "");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const savingRef = useRef(false);
  const ensuringRef = useRef(false);

  useEffect(() => {
    setSelectedCycleId(driveSave?.cycleId || "");
    setSavedUrl(driveSave?.existingUrl || "");
    setCycleOverrides({});
    setMessage("");
    setError("");
  }, [driveSave]);

  const cycles = driveSave?.cycles || [];
  const selectedCycle = useMemo(() => {
    const cycle = cycles.find((item) => item.id === selectedCycleId);
    return cycle ? { ...cycle, ...(cycleOverrides[cycle.id] || {}) } : null;
  }, [cycles, selectedCycleId, cycleOverrides]);
  if (!driveSave?.clienteId) return null;

  const structureReady = Boolean(selectedCycle?.driveRoteirosFolderId);

  const persistPdf = async (cycleId) => {
    if (!blob || !cycleId || savingRef.current) return false;
    if (savedUrl && !window.confirm("Atualizar o arquivo de roteiro já salvo no Drive?")) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await driveSave.onSave(blob, cycleId);
      setSavedUrl(result?.webViewLink || savedUrl);
      setMessage(result?.updatedExisting ? "Arquivo atualizado no Drive." : "PDF salvo no Drive.");
      return true;
    } catch (saveError) {
      setError(saveError.message || "Não foi possível salvar o PDF no Drive.");
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const ensureStructure = async () => {
    if (!selectedCycle || ensuringRef.current) return;
    ensuringRef.current = true;
    setEnsuring(true);
    setError("");
    try {
      const result = await driveSave.onEnsure(selectedCycle.id);
      if (!result?.ciclo?.driveRoteirosFolderId) {
        throw new Error("A pasta 01_ROTEIROS não foi retornada pela sincronização.");
      }
      setCycleOverrides((current) => ({ ...current, [selectedCycle.id]: result.ciclo }));
      setMessage("Estrutura do Drive pronta. Salvando o PDF...");
      await persistPdf(selectedCycle.id);
    } catch (ensureError) {
      setError(ensureError.message || "Não foi possível criar a estrutura do Drive.");
    } finally {
      ensuringRef.current = false;
      setEnsuring(false);
    }
  };

  const saveToDrive = async () => {
    if (!selectedCycle || !structureReady) return;
    await persistPdf(selectedCycle.id);
  };

  return (
    <div className="flex-1 rounded-xl border border-border bg-secondary/60 p-3" data-pdf-drive-controls>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-[11px] font-semibold text-muted-foreground">
          Ciclo para salvar em 01_ROTEIROS
          <select
            value={selectedCycleId}
            onChange={(event) => { setSelectedCycleId(event.target.value); setMessage(""); setError(""); }}
            disabled={saving || ensuring}
            className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground disabled:opacity-50"
          >
            <option value="">Selecionar ciclo...</option>
            {cycles.map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.nome_ciclo || cycle.mes_referencia}</option>)}
          </select>
        </label>

        {selectedCycle && !structureReady ? (
          <button type="button" onClick={() => void ensureStructure()} disabled={ensuring || saving} className="inline-flex items-center justify-center gap-2 rounded-xl border border-next-cyan/30 bg-next-cyan/10 px-3 py-2 text-xs font-semibold text-next-cyan disabled:opacity-50">
            {ensuring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderPlus className="h-3.5 w-3.5" />}
            {ensuring ? "Criando estrutura..." : "Criar estrutura do Drive"}
          </button>
        ) : null}

        {selectedCycle && structureReady ? (
          <button type="button" onClick={() => void saveToDrive()} disabled={saving || ensuring} className="inline-flex items-center justify-center gap-2 rounded-xl bg-next-cyan px-3 py-2 text-xs font-semibold text-black disabled:opacity-50">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : savedUrl ? <Save className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? "Salvando no Drive..." : savedUrl ? "Atualizar arquivo" : "Salvar no Drive"}
          </button>
        ) : null}
      </div>

      {!cycles.length ? <p className="mt-2 text-xs text-amber-400">Vincule a conversa a um ciclo antes de salvar o PDF.</p> : null}
      {message ? <p className="mt-2 flex items-center gap-1.5 text-xs text-green-400"><CheckCircle2 className="h-3.5 w-3.5" /> {message}</p> : null}
      {error ? <p className="mt-2 text-xs text-red-400">{error} A prévia continua disponível para tentar novamente.</p> : null}
      {savedUrl ? (
        <a href={savedUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-next-cyan hover:underline">
          <ExternalLink className="h-3.5 w-3.5" /> Salvo no Drive · Abrir arquivo
        </a>
      ) : null}
    </div>
  );
}

export function PdfPreviewDialog({ status, objectUrl, title, pdfBlob, driveSave, onDownload, onClose }) {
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
              {!preparing && <p className="text-[10px] text-muted-foreground">Confira o arquivo real antes de baixar. Você também pode salvá-lo manualmente no Drive.</p>}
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
            <object data={objectUrl} type="application/pdf" aria-label={`Documento PDF: ${title}`} className="h-full min-h-[20rem] w-full rounded-xl bg-white">
              <div className="flex h-full min-h-[20rem] flex-col items-center justify-center gap-2 rounded-xl bg-card p-6 text-center" data-pdf-inline-fallback>
                <p className="text-sm font-semibold text-foreground">Não foi possível exibir a prévia, mas o arquivo está pronto para baixar.</p>
                <p className="text-xs text-muted-foreground">Use o botão “Baixar PDF” abaixo.</p>
              </div>
            </object>
          )}
        </div>

        {!preparing && (
          <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:px-5">
            <DriveSaveControls blob={pdfBlob} driveSave={driveSave} />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground">Fechar</button>
              <button type="button" onClick={onDownload} className="flex items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90">
                <Download className="h-4 w-4" /> Baixar PDF
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default PdfPreviewDialog;
