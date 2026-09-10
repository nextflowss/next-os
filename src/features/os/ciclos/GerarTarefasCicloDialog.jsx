import { useMemo, useState } from "react";
import { CheckCircle2, ListChecks, Loader2, X } from "lucide-react";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { createTasksForCycle, normalizeTaskTemplates } from "@/lib/nextos";

export function GerarTarefasCicloDialog({ ciclo, produto, onClose, onSuccess }) {
  const [assignments, setAssignments] = useState({ gravacao: [], edicao: "" });
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const templates = useMemo(() => normalizeTaskTemplates(produto || 4), [produto]);

  const handleGenerate = async () => {
    setSaving(true);
    try {
      const tasks = await createTasksForCycle({
        cycle: ciclo,
        product: produto,
        overwrite: false,
        assignmentsByType: assignments,
      });
      setResult(tasks);
      await onSuccess?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={saving ? undefined : onClose}>
      <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-foreground">Gerar tarefas do ciclo</h2>
            <p className="mt-1 text-xs text-muted-foreground">Criação manual do checklist operacional antes da produção dos entregáveis.</p>
          </div>
          {!saving ? <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button> : null}
        </div>

        {result ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-green-400" />
            <div>
              <p className="font-bold text-foreground">Tarefas prontas</p>
              <p className="mt-1 text-sm text-muted-foreground">O ciclo possui {result.length} tarefa(s) operacionais. O videomaker grava, escolhe no próprio dispositivo apenas o material útil e envia somente os selecionados para edição. O arquivo final é enviado pelo entregável.</p>
            </div>
            <button type="button" onClick={onClose} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">Fechar</button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-xl border border-border bg-secondary p-4">
              <p className="text-sm font-semibold text-foreground">{ciclo.nome_ciclo}</p>
              <p className="mt-1 text-xs text-muted-foreground">Responsável do ciclo: definido no próprio ciclo. Ele será usado nas tarefas gerais.</p>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Etapas que serão criadas</p>
              <div className="space-y-2">
                {templates.map((template) => (
                  <div key={`${template.ordem}-${template.tipo}`} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground/80">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-secondary text-xs font-bold">{template.ordem}</span>
                    {template.titulo}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-sm font-semibold text-foreground">Delegações especializadas</p>
              <ResponsibleUserSelect resource="Tarefa" value={assignments.gravacao} onChange={(value) => setAssignments((current) => ({ ...current, gravacao: value }))} recommendedCategory="gravacao" required label="Responsáveis por gravação" multiple />
              <ResponsibleUserSelect resource="Tarefa" value={assignments.edicao} onChange={(value) => setAssignments((current) => ({ ...current, edicao: value }))} recommendedCategory="edicao" required label="Responsável por edição" />
              <p className="text-xs text-muted-foreground">Os selecionados em gravação serão vinculados às etapas 4, 5 e 6, incluindo a seleção dos takes para edição. O responsável por edição assume a etapa 7. As demais etapas continuam com o responsável operacional do ciclo. Ao iniciar a edição, o Next OS cria os entregáveis previstos no produto automaticamente e sem duplicar.</p>
            </div>

            <div className="flex justify-end gap-3">
              <button type="button" onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-muted-foreground">Cancelar</button>
              <button type="button" onClick={() => void handleGenerate()} disabled={saving || !ciclo.responsavel_id || assignments.gravacao.length === 0 || !assignments.edicao} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListChecks className="h-4 w-4" />}
                {saving ? "Gerando..." : "Gerar tarefas"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
