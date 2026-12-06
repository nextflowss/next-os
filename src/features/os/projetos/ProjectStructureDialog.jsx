import { useMemo, useState } from "react";
import { FileCheck2, Layers3, ListChecks, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { PROJECT_TASK_MODELS, buildProjectStructurePreview, createProjectStructure, projectTaskTypeLabel } from "@/services/projetos/project-structure.service";

export function ProjectStructureDialog({ projeto, produto, tarefas = [], onClose, onSuccess }) {
  const [saving, setSaving] = useState(false);
  const [assignments, setAssignments] = useState({});
  const [selectedModel, setSelectedModel] = useState("");
  const preview = useMemo(() => buildProjectStructurePreview({ project: projeto, product: produto, existingTasks: tarefas, selectedModel }), [projeto, produto, tarefas, selectedModel]);
  const modelLabel = PROJECT_TASK_MODELS.find((option) => option.value === preview.model)?.label;
  const taskTypes = useMemo(() => [...new Set(preview.pendingTemplates.map((item) => item.tipo))], [preview.pendingTemplates]);

  const generate = async () => {
    setSaving(true);
    try {
      const result = await createProjectStructure({ project: projeto, product: produto, assignmentsByType: assignments, selectedModel });
      toast.success(`${result.created.length} tarefa(s) criada(s).`);
      await onSuccess?.(result);
      onClose();
    } catch (error) {
      toast.error(error?.message || "Não foi possível gerar a estrutura do projeto.");
    } finally {
      setSaving(false);
    }
  };

  return <div className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={saving ? undefined : onClose}>
    <div className="max-h-[calc(100dvh-2rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-5 sm:p-6" onClick={(event) => event.stopPropagation()}>
      <div className="mb-5 flex items-start justify-between gap-4">
        <div><div className="flex items-center gap-2"><Layers3 className="h-5 w-5 text-next-pink"/><h2 className="text-xl font-black">Gerar estrutura do projeto</h2></div><p className="mt-1 text-sm text-muted-foreground">Revise tarefas, entregáveis previstos e responsáveis antes de criar.</p></div>
        {!saving ? <button type="button" onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-5 w-5"/></button> : null}
      </div>

      <div className="rounded-xl border border-border bg-secondary/40 p-4"><p className="font-bold">{projeto?.nome_projeto}</p><p className="mt-1 text-xs text-muted-foreground">{produto?.nome_produto || "Projeto personalizado"} · {preview.source === "catalogo" ? "Etapas definidas no Catálogo" : modelLabel || "Modelo a escolher"}</p></div>

      {preview.requiresModelSelection || selectedModel ? <div className="mt-4 rounded-xl border border-border p-4">
        <label htmlFor="project-task-model" className="block text-sm font-semibold">Modelo de tarefas</label>
        <p className="mt-1 text-xs text-muted-foreground">O serviço não tem um modelo claro no Catálogo. Escolha um para conferir as etapas antes de criar.</p>
        <select id="project-task-model" className="mt-2 w-full rounded-lg border border-border bg-card p-2 text-sm" value={selectedModel} disabled={saving} onChange={(event) => {
          setSelectedModel(event.target.value);
          setAssignments({});
        }}>
          <option value="">Selecione um modelo</option>
          {PROJECT_TASK_MODELS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div> : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border p-4"><div className="mb-3 flex items-center gap-2"><ListChecks className="h-4 w-4 text-next-cyan"/><div><h3 className="text-sm font-bold">Tarefas</h3><p className="text-[11px] text-muted-foreground">{preview.pendingTemplates.length} a criar · {preview.existingTasks.length} existentes</p></div></div><div className="space-y-2">{preview.templates.map((template) => { const exists = !preview.pendingTemplates.some((item) => item.titulo === template.titulo && item.tipo === template.tipo); return <div key={`${template.ordem}-${template.titulo}`} className={`flex gap-3 rounded-xl border p-3 ${exists ? "border-green-500/20 bg-green-500/5" : "border-border bg-secondary/30"}`}><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-card text-[11px] font-black text-muted-foreground">{template.ordem}</span><div><p className="text-sm font-semibold">{template.titulo}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{projectTaskTypeLabel(template.tipo)}{exists ? " · já existe" : ""}</p></div></div>; })}</div></section>
        <section className="rounded-2xl border border-border p-4"><div className="mb-3 flex items-center gap-2"><FileCheck2 className="h-4 w-4 text-next-pink"/><div><h3 className="text-sm font-bold">Entregáveis previstos</h3><p className="text-[11px] text-muted-foreground">Escopo do serviço no Catálogo</p></div></div>{preview.deliverables.length ? <div className="space-y-2">{preview.deliverables.map((item, index) => <div key={`${item.nome_peca}-${index}`} className="rounded-xl border border-border bg-secondary/30 px-3 py-2.5"><p className="text-sm font-semibold">{item.nome_peca}</p><p className="text-[11px] text-muted-foreground">{item.tipo_de_peca === "foto" && item.controle_entregavel === "lote" ? `${item.quantidade_total} fotos · 1 galeria` : String(item.tipo_de_peca || "entregável").replaceAll("_", " ")}</p></div>)}</div> : <div className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">Nenhum entregável pré-configurado.</div>}<p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">Os entregáveis não são criados agora. O Next OS os garante ao iniciar a etapa operacional de produção/edição, sem duplicar.</p></section>
      </div>

      {taskTypes.length ? <section className="mt-4 rounded-2xl border border-border bg-secondary/20 p-4"><h3 className="text-sm font-bold">Responsáveis por etapa</h3><p className="mt-1 text-xs text-muted-foreground">Opcional. Sem alteração, usa o responsável operacional do projeto.</p><div className="mt-4 grid gap-4 md:grid-cols-2">{taskTypes.map((type) => <ResponsibleUserSelect key={type} resource="Tarefa" value={assignments[type] || ""} onChange={(value) => setAssignments((current) => ({ ...current, [type]: value }))} label={projectTaskTypeLabel(type)} recommendedCategory={type}/>)}</div></section> : null}

      <div className="mt-5 flex flex-col-reverse gap-2 border-t border-border pt-5 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} disabled={saving} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm">Cancelar</button><button type="button" onClick={() => void generate()} disabled={saving || preview.requiresModelSelection || preview.pendingTemplates.length === 0} className="inline-flex items-center justify-center gap-2 rounded-xl bg-next-pink px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin"/> : <Layers3 className="h-4 w-4"/>}{saving ? "Criando..." : preview.requiresModelSelection ? "Escolha um modelo" : preview.pendingTemplates.length ? `Criar ${preview.pendingTemplates.length} tarefa(s)` : "Estrutura já criada"}</button></div>
    </div>
  </div>;
}
