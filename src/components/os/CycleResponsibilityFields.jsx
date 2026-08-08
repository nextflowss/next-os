import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";

const GENERATED_SPECIALIZED_TYPES = [
  { type: "gravacao", category: "gravacao", label: "Tarefas de gravação" },
  { type: "edicao", category: "edicao", label: "Tarefas de edição" },
];

export function CycleResponsibilityFields({
  responsibleId,
  onResponsibleChange,
  taskAssignments = {},
  onTaskAssignmentChange = undefined,
  includeTaskAssignments = false,
  disabled = false,
}) {
  return (
    <div className="space-y-4 rounded-2xl border border-border bg-secondary/40 p-4">
      <ResponsibleUserSelect
        resource="CicloMensal"
        value={responsibleId || ""}
        onChange={onResponsibleChange}
        required
        disabled={disabled}
        label="Responsável operacional do ciclo"
      />
      {includeTaskAssignments ? (
        <div className="space-y-4 border-t border-border pt-4">
          <div>
            <p className="text-sm font-semibold text-foreground">Responsáveis das tarefas especializadas</p>
            <p className="mt-1 text-xs text-muted-foreground">Os demais tipos usam o responsável operacional do ciclo.</p>
          </div>
          {GENERATED_SPECIALIZED_TYPES.map(({ type, category, label }) => (
            <ResponsibleUserSelect
              key={type}
              resource="Tarefa"
              value={taskAssignments[type] || ""}
              onChange={(responsibleId) => onTaskAssignmentChange?.(type, responsibleId)}
              recommendedCategory={category}
              required
              disabled={disabled}
              label={label}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function hasRequiredGeneratedTaskAssignments(assignments = {}) {
  return GENERATED_SPECIALIZED_TYPES.every(({ type }) => Boolean(assignments[type]));
}
