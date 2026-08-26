import { useMemo, useState } from "react";
import { Search, UserRound, X } from "lucide-react";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { useResponsibleDirectory } from "@/hooks/next-os/useNextOS";
import { isSelectableResponsible } from "@/lib/responsible-users";

const GENERATED_SPECIALIZED_TYPES = [
  { type: "gravacao", category: "gravacao", label: "Tarefas de gravação" },
  { type: "edicao", category: "edicao", label: "Tarefas de edição" },
];

export function CycleResponsibilityFields({
  responsibleId,
  onResponsibleChange,
  responsibleIds = undefined,
  onResponsibleIdsChange = undefined,
  taskAssignments = {},
  onTaskAssignmentChange = undefined,
  includeTaskAssignments = false,
  disabled = false,
}) {
  const multiMode = Array.isArray(responsibleIds) && typeof onResponsibleIdsChange === "function";

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-secondary/40 p-4">
      {multiMode ? (
        <CycleResponsibleMultiSelect
          value={responsibleIds}
          onChange={(nextIds) => {
            onResponsibleIdsChange(nextIds);
            onResponsibleChange?.(nextIds[0] || "");
          }}
          disabled={disabled}
        />
      ) : (
        <ResponsibleUserSelect
          resource="CicloMensal"
          value={responsibleId || ""}
          onChange={onResponsibleChange}
          required
          disabled={disabled}
          label="Responsável operacional do ciclo"
        />
      )}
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

function CycleResponsibleMultiSelect({ value = [], onChange, disabled = false }) {
  const directoryQuery = useResponsibleDirectory("CicloMensal");
  const [search, setSearch] = useState("");
  const directory = directoryQuery.data || [];
  const selectedIds = useMemo(() => [...new Set((value || []).filter(Boolean))], [value]);
  const selectable = useMemo(() => directory.filter((profile) => isSelectableResponsible(profile, "CicloMensal")), [directory]);
  const visible = selectable
    .filter((profile) => !search || profile.nome.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const selectedProfiles = selectedIds.map((id) => directory.find((profile) => profile.id === id)).filter(Boolean);

  const toggle = (id) => {
    if (selectedIds.includes(id)) onChange?.(selectedIds.filter((current) => current !== id));
    else onChange?.([...selectedIds, id]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-widest text-muted-foreground">Responsáveis operacionais do ciclo *</span>
        <span className="text-[11px] text-muted-foreground">{selectedIds.length} selecionado(s)</span>
      </div>

      {selectedProfiles.length ? (
        <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-2">
          {selectedProfiles.map((profile, index) => (
            <span key={profile.id} className="inline-flex items-center gap-1.5 rounded-full border border-next-pink/20 bg-next-pink/10 px-2.5 py-1 text-xs text-foreground">
              {index === 0 ? <span className="font-semibold text-next-pink">Principal</span> : null}
              <span>{profile.nome}</span>
              <button type="button" onClick={() => toggle(profile.id)} disabled={disabled} className="text-muted-foreground hover:text-foreground disabled:opacity-50" title={`Remover ${profile.nome}`}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome..." disabled={disabled || directoryQuery.isPending} className="w-full rounded-xl border border-border bg-secondary py-2.5 pl-9 pr-3 text-sm text-foreground focus:border-next-pink/50 focus:outline-none disabled:opacity-50" />
      </div>

      <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-border bg-secondary/40 p-2">
        {directoryQuery.isPending ? <p className="p-2 text-xs text-muted-foreground">Carregando responsáveis...</p> : null}
        {!directoryQuery.isPending && visible.length === 0 ? <p className="p-2 text-xs text-muted-foreground">Nenhum responsável elegível encontrado.</p> : null}
        {visible.map((profile) => {
          const checked = selectedIds.includes(profile.id);
          return (
            <button key={profile.id} type="button" disabled={disabled} onClick={() => toggle(profile.id)} className={`w-full rounded-lg border p-3 text-left transition disabled:opacity-50 ${checked ? "border-next-pink/40 bg-next-pink/10" : "border-border bg-card hover:border-next-cyan/30"}`}>
              <div className="flex items-center gap-2">
                <UserRound className="h-4 w-4 shrink-0 text-next-cyan" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{profile.nome}</p>
                  <p className="text-[11px] text-muted-foreground">{checked ? "Selecionado" : "Clique para adicionar"}</p>
                </div>
                <span className={`h-4 w-4 rounded border ${checked ? "border-next-pink bg-next-pink" : "border-border"}`} />
              </div>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">O primeiro selecionado é mantido como responsável principal para compatibilidade com tarefas, entregáveis, filtros e relatórios existentes.</p>
    </div>
  );
}

export function hasRequiredGeneratedTaskAssignments(assignments = {}) {
  return GENERATED_SPECIALIZED_TYPES.every(({ type }) => Boolean(assignments[type]));
}
