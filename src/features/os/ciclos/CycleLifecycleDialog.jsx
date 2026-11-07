import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  archiveCycleCascade,
  previewCycleCascade,
  purgeCycleCascade,
  restoreCycleCascade,
} from "@/commands/ciclos/ciclo.commands";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { unwrapCommandResult } from "@/services/core/command-result";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";

const ACTION_COPY = {
  archive: {
    title: "Arquivar ciclo?",
    description: "Este ciclo, suas tarefas e seus entregáveis serão arquivados.",
    button: "Arquivar ciclo",
    pending: "Arquivando...",
    success: "Ciclo arquivado com sucesso.",
  },
  restore: {
    title: "Restaurar ciclo?",
    description: "O ciclo será restaurado por completo, incluindo tarefas, entregáveis, agenda e lançamentos financeiros do período vinculado ao ciclo.",
    button: "Restaurar ciclo",
    pending: "Restaurando...",
    success: "Ciclo e registros vinculados restaurados com sucesso.",
  },
  purge: {
    title: "Excluir ciclo permanentemente?",
    description: "Revise a prévia antes de confirmar. Esta operação não poderá ser desfeita.",
    button: "Excluir permanentemente",
    pending: "Excluindo...",
    success: "Ciclo excluído permanentemente.",
  },
};

function operationError(error) {
  return {
    message: error?.message || "Não foi possível concluir a operação.",
    partial: error?.partial === true,
    completedStages: error?.details?.completedStages || [],
    errorCode: error?.details?.errorCode || error?.code || "",
  };
}

export function CycleLifecycleDialog({ action, ciclo, open, onOpenChange, onSuccess }) {
  const [preview, setPreview] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const copy = ACTION_COPY[action] || ACTION_COPY.archive;

  useEffect(() => {
    setPreview(null);
    setConfirmation("");
    setError(null);
    if (!open || action !== "purge" || !ciclo?.id) return undefined;

    let active = true;
    setLoadingPreview(true);
    previewCycleCascade(ciclo.id)
      .then((result) => unwrapCommandResult(result))
      .then((data) => { if (active) setPreview(data); })
      .catch((caught) => { if (active) setError(operationError(caught)); })
      .finally(() => { if (active) setLoadingPreview(false); });
    return () => { active = false; };
  }, [action, ciclo?.id, open]);

  const handleOpenChange = (nextOpen) => {
    if (!submitting) onOpenChange(nextOpen);
  };

  const handleConfirm = async () => {
    if (!ciclo?.id || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      let result;
      if (action === "archive") result = unwrapCommandResult(await archiveCycleCascade(ciclo.id));
      else if (action === "restore") result = unwrapCommandResult(await restoreCycleCascade(ciclo.id));
      else result = unwrapCommandResult(await purgeCycleCascade(ciclo.id, {
        confirmation,
        previewToken: preview?.previewToken,
      }));

      toast.success(copy.success);
      if (result?.warnings?.length) toast.warning(result.warnings[0]);
      await onSuccess?.(result);
      onOpenChange(false);
    } catch (caught) {
      setError(operationError(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const purgeReady = action !== "purge" || (preview && confirmation === "EXCLUIR");

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription className="text-muted-foreground">{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4 text-sm">
          <div className="rounded-xl border border-border bg-secondary p-3">
            <p className="font-semibold text-foreground">{ciclo?.nome_ciclo || "Ciclo mensal"}</p>
            <p className="text-muted-foreground">Período: {cyclePeriodDisplay(ciclo, {}, "numeric") || "não informado"}</p>
          </div>

          {action === "purge" ? (
            loadingPreview ? (
              <div className="flex items-center gap-3 rounded-xl border border-border p-4 text-muted-foreground" role="status">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-border border-t-red-400" />
                Carregando prévia segura...
              </div>
            ) : preview ? (
              <>
                <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4">
                  <p><strong>{preview.tarefas}</strong> tarefas serão excluídas.</p>
                  <p><strong>{preview.pecas}</strong> entregáveis serão excluídos.</p>
                </div>
                <div className="rounded-xl border border-border p-4 text-muted-foreground">
                  <p className="font-semibold text-foreground">Referências preservadas</p>
                  <p>Financeiro: {preview.preservados?.financeiro || 0}</p>
                  <p>Conversas/mensagens de IA: {(preview.preservados?.conversasIA || 0) + (preview.preservados?.mensagensIA || 0)}</p>
                  <p>RegistroIA e EventoSistema: {(preview.preservados?.registrosIA || 0) + (preview.preservados?.eventosSistema || 0)}</p>
                  <p>Referências de arquivos/pastas do Drive: {preview.preservados?.driveReferences || 0}</p>
                  <p className="mt-2">Nenhum arquivo ou pasta do Google Drive será excluído.</p>
                </div>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">Digite EXCLUIR para confirmar</span>
                  <input
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    autoComplete="off"
                    aria-label="Digite EXCLUIR para confirmar"
                    className="w-full rounded-xl border border-red-500/30 bg-secondary px-4 py-2.5 text-foreground outline-none focus:border-red-400"
                    aria-describedby="purge-warning"
                  />
                  <span id="purge-warning" className="mt-1 block text-xs text-red-300">A exclusão permanente é irreversível.</span>
                </label>
              </>
            ) : null
          ) : null}

          {error ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-200" role="alert">
              <p className="font-semibold">{error.partial ? "Operação parcialmente concluída" : "Operação não concluída"}</p>
              <p>{error.message}</p>
              {error.completedStages.length ? <p className="mt-2 text-xs">Etapas concluídas: {error.completedStages.join(", ")}</p> : null}
              {error.errorCode ? <p className="mt-1 text-xs">Código: {error.errorCode}</p> : null}
            </div>
          ) : null}
        </div>

        <AlertDialogFooter className="gap-2 sm:gap-0">
          <AlertDialogCancel disabled={submitting} className="border-border bg-secondary text-foreground hover:bg-secondary/80">Cancelar</AlertDialogCancel>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting || loadingPreview || !purgeReady}
            className={`inline-flex h-10 items-center justify-center rounded-md px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 ${action === "purge" ? "bg-red-600 hover:bg-red-500" : action === "archive" ? "bg-amber-600 hover:bg-amber-500" : "bg-next-cyan/80 hover:bg-next-cyan"}`}
          >
            {submitting ? copy.pending : copy.button}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
