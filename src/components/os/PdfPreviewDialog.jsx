import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, ExternalLink, FileText, FolderPlus, Loader2, Printer, Save, Share2, X } from "lucide-react";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";

function DriveSaveControls({ blob, driveSave }) {
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState(driveSave?.clienteId || "");
  const [selectedCycleId, setSelectedCycleId] = useState(driveSave?.cycleId || "");
  const [selectedPieceId, setSelectedPieceId] = useState(driveSave?.pieceId || "");
  const [cycleOverrides, setCycleOverrides] = useState({});
  const [saving, setSaving] = useState(false);
  const [ensuring, setEnsuring] = useState(false);
  const [savedUrl, setSavedUrl] = useState(driveSave?.existingUrl || "");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const savingRef = useRef(false);
  const ensuringRef = useRef(false);

  useEffect(() => {
    setSelectorOpen(false);
    setSelectedClientId(driveSave?.clienteId || "");
    setSelectedCycleId(driveSave?.cycleId || "");
    setSelectedPieceId(driveSave?.pieceId || "");
    setSavedUrl(driveSave?.existingUrl || "");
    setCycleOverrides({});
    setMessage("");
    setError("");
  }, [driveSave]);

  const clients = driveSave?.clients || [];
  const cycles = useMemo(() => (driveSave?.cycles || []).filter((cycle) => (
    (cycle.id === driveSave?.cycleId || cycle.cliente_id === selectedClientId)
    && (!driveSave?.cycleId || cycle.id === driveSave.cycleId)
  )), [driveSave, selectedClientId]);
  const pieces = useMemo(() => (driveSave?.pieces || []).filter((piece) => {
    const pieceCycle = (driveSave?.cycles || []).find((cycle) => cycle.id === piece.ciclo_mensal_id);
    const pieceClientId = piece.cliente_id || pieceCycle?.cliente_id || "";
    return pieceClientId === selectedClientId
      && piece.ciclo_mensal_id === selectedCycleId
      && (!driveSave?.pieceId || piece.id === driveSave.pieceId);
  }), [driveSave, selectedClientId, selectedCycleId]);
  const selectedCycle = useMemo(() => {
    const cycle = cycles.find((item) => item.id === selectedCycleId);
    return cycle ? { ...cycle, ...(cycleOverrides[cycle.id] || {}) } : null;
  }, [cycles, selectedCycleId, cycleOverrides]);
  if (!driveSave) return null;

  const structureReady = Boolean(selectedCycle?.driveRoteirosFolderId);
  const targetFolderLabel = driveSave?.fileRole === "producao" ? "02_ROTEIROS_PRODUCAO" : "01_ROTEIROS";
  const hasContext = Boolean(selectedClientId && selectedCycleId);
  const selectedClient = clients.find((item) => item.id === selectedClientId);
  const clientLabel = selectedClient?.nome || selectedClient?.nome_fantasia || selectedClient?.razao_social || "Cliente";
  const cycleLabel = cyclePeriodDisplay(selectedCycle, {}, "numeric") || selectedCycle?.nome_ciclo || "Sem período";
  const computedFileName = driveSave?.fileRole
    ? `Roteiros - ${driveSave.fileRole === "producao" ? "Producao" : "Cliente"} - ${clientLabel} - ${cycleLabel}.pdf`
    : driveSave?.fileName || "";
  const context = {
    clienteId: selectedClientId,
    cycleId: selectedCycleId,
    pieceId: selectedPieceId,
    ...(computedFileName ? { fileName: computedFileName } : {}),
    ...(driveSave?.fileRole ? { fileRole: driveSave.fileRole } : {}),
  };

  const persistPdf = async (selectedContext) => {
    if (!blob || !selectedContext?.clienteId || !selectedContext?.cycleId || savingRef.current) return false;
    if (savedUrl && !window.confirm("Atualizar o arquivo de roteiro já salvo no Drive?")) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await driveSave.onSave(blob, selectedContext);
      setSavedUrl(result?.webViewLink || savedUrl);
      const successParts = [result?.updatedExisting ? "Arquivo atualizado no Drive." : "PDF salvo no Drive."];
      if (result?.titleSync?.updated > 0) {
        successParts.push(`${result.titleSync.updated} ${result.titleSync.updated === 1 ? "tema foi preenchido" : "temas foram preenchidos"} automaticamente nos entregáveis.`);
      }
      if (result?.titleSync?.preserved > 0) {
        successParts.push(`${result.titleSync.preserved} ${result.titleSync.preserved === 1 ? "tema já preenchido foi preservado" : "temas já preenchidos foram preservados"}.`);
      }
      if (result?.titleSync?.missing > 0) {
        successParts.push(`${result.titleSync.missing} ${result.titleSync.missing === 1 ? "roteiro ficou sem entregável correspondente" : "roteiros ficaram sem entregável correspondente"}.`);
      }
      if (result?.titleSyncWarning) successParts.push(result.titleSyncWarning);
      setMessage(successParts.join(" "));
      setSelectorOpen(false);
      return true;
    } catch (saveError) {
      const code = String(saveError?.code || "").trim();
      const safeCode = /^[A-Z][A-Z0-9_]{2,64}$/.test(code) ? ` · Código: ${code}` : "";
      setError((saveError?.message || "Não foi possível salvar o PDF no Drive.") + safeCode);
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const ensureStructure = async (selectedContext) => {
    if (!selectedCycle || ensuringRef.current) return;
    ensuringRef.current = true;
    setEnsuring(true);
    setError("");
    try {
      const result = await driveSave.onEnsure(selectedContext);
      if (!result?.ciclo?.driveRoteirosFolderId) {
        throw new Error("A estrutura do Drive não foi retornada pela sincronização.");
      }
      setCycleOverrides((current) => ({ ...current, [selectedCycle.id]: result.ciclo }));
      setMessage("Estrutura do Drive pronta. Salvando o PDF...");
      await persistPdf(selectedContext);
    } catch (ensureError) {
      setError(ensureError.message || "Não foi possível criar a estrutura do Drive.");
    } finally {
      ensuringRef.current = false;
      setEnsuring(false);
    }
  };

  const saveToDrive = async () => {
    if (!hasContext) {
      setSelectorOpen(true);
      setError("");
      return;
    }
    if (!selectedCycle) {
      setSelectorOpen(true);
      setError("Selecione um ciclo válido para este cliente.");
      return;
    }
    if (!structureReady) {
      await ensureStructure(context);
      return;
    }
    await persistPdf(context);
  };

  return (
    <div className="flex-1 rounded-xl border border-border bg-secondary/60 p-3" data-pdf-drive-controls>
      {!selectorOpen ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {hasContext ? `Salvar manualmente na pasta ${targetFolderLabel} do ciclo vinculado.` : "O contexto será solicitado somente para salvar no Drive."}
          </p>
          <button type="button" onClick={() => void saveToDrive()} disabled={saving || ensuring} className="os-action-drive-solid inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50">
            {saving || ensuring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : structureReady ? <Save className="h-3.5 w-3.5" /> : <FolderPlus className="h-3.5 w-3.5" />}
            {saving ? "Salvando no Drive..." : ensuring ? `Preparando ${targetFolderLabel}...` : savedUrl ? "Atualizar arquivo" : "Salvar no Drive"}
          </button>
        </div>
      ) : (
        <>
          <button type="button" aria-label="Fechar seleção do Drive" onClick={() => setSelectorOpen(false)} className="fixed inset-0 z-[145] hidden bg-black/65 max-sm:block" />
          <div className="fixed inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))] bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-[150] flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl sm:static sm:block sm:max-h-none sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent sm:shadow-none" data-pdf-drive-context-selector>
          <div className="flex flex-shrink-0 items-start justify-between gap-3 border-b border-border p-4 sm:block sm:border-0 sm:p-0">
            <div><p className="text-sm font-bold text-foreground sm:text-xs sm:font-semibold">Salvar roteiro no Drive</p><p className="mt-1 text-xs text-muted-foreground sm:hidden">Escolha cliente e ciclo. O PDF será salvo em {targetFolderLabel}.</p></div>
            <button type="button" onClick={() => setSelectorOpen(false)} disabled={saving || ensuring} className="rounded-lg border border-border bg-secondary p-2 text-muted-foreground sm:hidden" aria-label="Fechar seleção"><X className="h-4 w-4" /></button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:overflow-visible sm:p-0">
          <p className="hidden text-xs font-semibold text-foreground sm:block">Contexto para salvar em {targetFolderLabel}</p>
          <div className="grid gap-4 sm:grid-cols-3 sm:gap-3">
            <label className="text-[11px] font-semibold text-muted-foreground">
              Cliente *
              <select
                value={selectedClientId}
                onChange={(event) => { setSelectedClientId(event.target.value); setSelectedCycleId(""); setSelectedPieceId(""); setMessage(""); setError(""); }}
                disabled={Boolean(driveSave.clienteId) || saving || ensuring}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-secondary px-3 py-2 text-base text-foreground disabled:opacity-60 sm:min-h-0 sm:rounded-lg sm:bg-card sm:text-xs"
              >
                <option value="">Selecionar cliente...</option>
                {clients.map((client) => <option key={client.id} value={client.id}>{client.nome || client.nome_fantasia || client.razao_social}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-semibold text-muted-foreground">
              Ciclo mensal *
              <select
                value={selectedCycleId}
                onChange={(event) => { setSelectedCycleId(event.target.value); setSelectedPieceId(""); setMessage(""); setError(""); }}
                disabled={!selectedClientId || Boolean(driveSave.cycleId) || saving || ensuring}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-secondary px-3 py-2 text-base text-foreground disabled:opacity-60 sm:min-h-0 sm:rounded-lg sm:bg-card sm:text-xs"
              >
                <option value="">Selecionar ciclo...</option>
                {cycles.map((cycle) => <option key={cycle.id} value={cycle.id}>{cyclePeriodDisplay(cycle, {}, "numeric") || cycle.nome_ciclo || "Sem período"}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-semibold text-muted-foreground">
              Entregável (opcional)
              <select
                value={selectedPieceId}
                onChange={(event) => { setSelectedPieceId(event.target.value); setMessage(""); setError(""); }}
                disabled={!selectedCycleId || Boolean(driveSave.pieceId) || saving || ensuring}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-secondary px-3 py-2 text-base text-foreground disabled:opacity-60 sm:min-h-0 sm:rounded-lg sm:bg-card sm:text-xs"
              >
                <option value="">Sem entregável</option>
                {pieces.map((piece) => <option key={piece.id} value={piece.id}>{piece.nome_peca}</option>)}
              </select>
            </label>
          </div>
          </div>
          <div className="flex flex-shrink-0 flex-col-reverse gap-2 border-t border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:border-0 sm:bg-transparent sm:p-0 sm:pt-3">
            <button type="button" onClick={() => setSelectorOpen(false)} disabled={saving || ensuring} className="min-h-11 rounded-xl border border-border bg-secondary px-3 py-2 text-sm font-semibold text-foreground disabled:opacity-50 sm:min-h-0 sm:bg-card sm:text-xs">Cancelar</button>
            <button type="button" onClick={() => void saveToDrive()} disabled={!hasContext || saving || ensuring} className="os-action-drive-solid inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50 sm:min-h-0 sm:text-xs">
              {saving || ensuring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : structureReady ? <Save className="h-3.5 w-3.5" /> : <FolderPlus className="h-3.5 w-3.5" />}
              {saving ? "Salvando..." : ensuring ? "Preparando..." : structureReady ? "Salvar no Drive" : "Criar estrutura e salvar"}
            </button>
          </div>
        </div>
        </>
      )}

      {message ? <p className="mt-2 flex items-center gap-1.5 text-xs text-green-400"><CheckCircle2 className="h-3.5 w-3.5" /> {message}</p> : null}
      {error ? <p className="mt-2 text-xs text-red-400">{error} A prévia continua disponível para tentar novamente.</p> : null}
      {savedUrl ? (
        <a href={savedUrl} rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-next-cyan hover:underline">
          <ExternalLink className="h-3.5 w-3.5" /> Salvo no Drive · Abrir arquivo
        </a>
      ) : null}
    </div>
  );
}

export function PdfPreviewDialog({ status, objectUrl, title, pdfBlob, driveSave, onShare, onDownload, onPrint, onClose }) {
  const preparing = status === "preparing";
  const dialogRef = useRef(null);
  const pdfRef = useRef(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const target = !preparing && objectUrl ? pdfRef.current : dialogRef.current;
      target?.focus?.({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [preparing, objectUrl]);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="os-modal-overlay pointer-events-auto fixed inset-0 z-[120] flex items-center justify-center overscroll-contain bg-black/75 p-2 backdrop-blur-sm outline-none sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={preparing ? "Preparando prévia do PDF" : `Prévia do PDF ${title}`}
      data-pdf-preview-dialog
      onPointerDown={(event) => {
        event.stopPropagation();
        if (!preparing && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl sm:h-[92dvh]">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 flex-shrink-0 text-next-purple" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-foreground">{preparing ? "Preparando prévia..." : title}</h2>
              {!preparing && <p className="text-[10px] text-muted-foreground">Confira o arquivo real antes de baixar ou compartilhar. Você também pode salvá-lo manualmente no Drive.</p>}
            </div>
          </div>
          {!preparing && (
            <button type="button" onClick={onClose} aria-label="Fechar prévia" className="rounded-lg border border-border bg-secondary p-2 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-hidden bg-foreground/5 p-2 sm:p-3" data-pdf-preview-viewport>
          {preparing ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-next-pink" />
              <p className="text-sm font-semibold text-foreground">Preparando prévia...</p>
              <p className="text-xs text-muted-foreground">Aguarde enquanto o PDF é paginado.</p>
            </div>
          ) : (
            <object
              ref={pdfRef}
              tabIndex={0}
              data={objectUrl}
              type="application/pdf"
              aria-label={`Documento PDF: ${title}`}
              className="pointer-events-auto h-full min-h-0 w-full rounded-xl bg-white outline-none"
              data-pdf-preview-object
            >
              <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 rounded-xl bg-card p-6 text-center" data-pdf-inline-fallback>
                <p className="text-sm font-semibold text-foreground">Não foi possível exibir a prévia, mas o arquivo está pronto para baixar.</p>
                <p className="text-xs text-muted-foreground">Use o botão “Baixar PDF” abaixo.</p>
              </div>
            </object>
          )}
        </div>

        {!preparing && (
          <div className="flex flex-shrink-0 flex-col gap-3 border-t border-border px-4 py-3 sm:px-5" data-pdf-preview-actions>
            <DriveSaveControls blob={pdfBlob} driveSave={driveSave} />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground">Fechar</button>
              <button type="button" onClick={onPrint} className="flex items-center justify-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-secondary/80">
                <Printer className="h-4 w-4" /> Imprimir PDF
              </button>
              {onShare ? (
                <button type="button" onClick={onShare} className="flex items-center justify-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-secondary/80">
                  <Share2 className="h-4 w-4" /> Compartilhar PDF
                </button>
              ) : null}
              <button type="button" onClick={onDownload} className="os-action-document flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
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
