import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { projectCascadeService } from "@/services/projetos/project-cascade.service";

const COPY = {
  archive: {
    title: "Arquivar projeto?",
    description: "Projeto, tarefas, entregáveis e agenda vinculados sairão das listagens ativas e poderão ser restaurados.",
    button: "Arquivar projeto",
    pending: "Arquivando...",
    success: "Projeto arquivado.",
  },
  restore: {
    title: "Restaurar projeto?",
    description: "O projeto e os registros arquivados junto com ele voltarão às listagens ativas.",
    button: "Restaurar projeto",
    pending: "Restaurando...",
    success: "Projeto restaurado.",
  },
  purge: {
    title: "Excluir projeto permanentemente?",
    description: "Tarefas, entregáveis e agenda vinculados serão apagados. Registros financeiros serão preservados sem o vínculo com o projeto. Arquivos do Drive não serão excluídos.",
    button: "Excluir permanentemente",
    pending: "Excluindo...",
    success: "Projeto excluído permanentemente.",
  },
};

export function ProjectLifecycleDialog({ action, projeto, open, onOpenChange, onSuccess }) {
  const [preview, setPreview] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const copy = COPY[action] || COPY.archive;

  useEffect(() => {
    setError("");
    setConfirmation("");
    setPreview(null);
    if (!open || action !== "purge" || !projeto?.id) return;
    let active = true;
    setLoadingPreview(true);
    projectCascadeService.preview(projeto.id)
      .then((data) => { if (active) setPreview(data); })
      .catch((caught) => { if (active) setError(caught?.message || "Não foi possível carregar a prévia."); })
      .finally(() => { if (active) setLoadingPreview(false); });
    return () => { active = false; };
  }, [action, open, projeto?.id]);

  const confirm = async () => {
    if (!projeto?.id || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const result = action === "archive"
        ? await projectCascadeService.archive(projeto.id)
        : action === "restore"
          ? await projectCascadeService.restore(projeto.id)
          : await projectCascadeService.purge(projeto.id, confirmation);
      toast.success(copy.success);
      for (const warning of result?.warnings || []) toast.warning(warning);
      await onSuccess?.(result);
      onOpenChange(false);
    } catch (caught) {
      setError(caught?.message || "Não foi possível concluir a operação.");
    } finally {
      setSubmitting(false);
    }
  };

  const ready = action !== "purge" || (preview && confirmation === "EXCLUIR");

  return (
    <AlertDialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription className="text-muted-foreground">{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4 text-sm">
          <div className="rounded-xl border border-border bg-secondary p-3">
            <p className="font-semibold text-foreground">{projeto?.nome_projeto || "Projeto"}</p>
          </div>

          {action === "purge" ? loadingPreview ? (
            <div className="rounded-xl border border-border p-4 text-muted-foreground">Carregando prévia...</div>
          ) : preview ? (
            <>
              <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4">
                <p><strong>{preview.tarefas || 0}</strong> tarefas serão excluídas.</p>
                <p><strong>{preview.pecas || 0}</strong> entregáveis serão excluídos.</p>
                <p><strong>{preview.agenda || 0}</strong> compromissos de agenda serão excluídos.</p>
              </div>
              <div className="rounded-xl border border-border p-4 text-muted-foreground">
                <p className="font-semibold text-foreground">Preservados</p>
                <p>Financeiro: {preview.preservados?.financeiro || 0}</p>
                <p>Drive: nenhum arquivo ou pasta será apagado.</p>
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">Digite EXCLUIR para confirmar</span>
                <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="w-full rounded-xl border border-red-500/30 bg-secondary px-4 py-2.5 text-foreground outline-none focus:border-red-400" />
              </label>
            </>
          ) : null : null}

          {error ? <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-200">{error}</div> : null}
        </div>

        <AlertDialogFooter className="gap-2 sm:gap-0">
          <AlertDialogCancel disabled={submitting} className="border-border bg-secondary text-foreground hover:bg-secondary/80">Cancelar</AlertDialogCancel>
          <button type="button" onClick={() => void confirm()} disabled={submitting || loadingPreview || !ready} className={`inline-flex h-10 items-center justify-center rounded-md px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${action === "purge" ? "bg-red-600 hover:bg-red-500" : action === "archive" ? "bg-amber-600 hover:bg-amber-500" : "bg-next-cyan/80 hover:bg-next-cyan"}`}>
            {submitting ? copy.pending : copy.button}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
