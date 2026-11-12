import { useMemo, useState } from "react";
import { AlertTriangle, Search, UserRound, X } from "lucide-react";

import { useResponsibleDirectory } from "@/hooks/next-os/useNextOS";
import {
  RESPONSIBILITY_CATEGORY_LABELS,
  isSelectableResponsible,
} from "@/lib/responsible-users";

const ROLE_LABELS = {
  admin: "Admin",
  producao: "Produção",
  comercial: "Comercial",
  financeiro: "Financeiro",
};

export function ResponsibleUserSelect({
  resource,
  value = undefined,
  onChange,
  recommendedCategory = "",
  required = false,
  label = "Responsável",
  disabled = false,
  multiple = false,
  compact = false,
}) {
  const directoryQuery = useResponsibleDirectory(resource);
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(!recommendedCategory);
  const [expanded, setExpanded] = useState(!compact);
  const directory = directoryQuery.data || [];
  const selectedIds = useMemo(() => {
    const values = multiple ? (Array.isArray(value) ? value : [value]) : [value];
    return [...new Set(values.filter(Boolean).map(String))];
  }, [multiple, value]);
  const selectedProfiles = selectedIds.map((id) => directory.find((profile) => profile.id === id)).filter(Boolean);
  const selectable = useMemo(() => directory.filter((profile) => isSelectableResponsible(profile, resource)), [directory, resource]);
  const recommended = useMemo(() => recommendedCategory
    ? selectable.filter((profile) => profile.categorias_responsabilidade?.includes(recommendedCategory))
    : selectable, [selectable, recommendedCategory]);
  const visible = (showAll ? selectable : recommended)
    .filter((profile) => !search || profile.nome.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")))
    .sort((a, b) => {
      const aRecommended = recommendedCategory && a.categorias_responsabilidade?.includes(recommendedCategory) ? 0 : 1;
      const bRecommended = recommendedCategory && b.categorias_responsabilidade?.includes(recommendedCategory) ? 0 : 1;
      return aRecommended - bRecommended || a.nome.localeCompare(b.nome, "pt-BR");
    });
  const selectedInactive = selectedProfiles.find((profile) => !isSelectableResponsible(profile, resource)) || null;
  const selectedUnavailable = selectedIds.find((id) => !directory.some((profile) => profile.id === id)) || "";
  const selectedSummary = selectedProfiles.length
    ? selectedProfiles.map((profile) => profile.nome).join(", ")
    : selectedIds.length
      ? (directoryQuery.isPending ? "Carregando responsável..." : "Responsável selecionado")
      : "Nenhum responsável selecionado";

  const toggleProfile = (profile) => {
    if (!multiple) {
      onChange?.(profile.id, profile);
      if (compact) setExpanded(false);
      return;
    }
    const nextIds = selectedIds.includes(profile.id)
      ? selectedIds.filter((id) => id !== profile.id)
      : [...selectedIds, profile.id];
    onChange?.(nextIds, profile);
  };

  if (compact && !expanded) {
    return (
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-widest text-muted-foreground">{label}{required ? " *" : ""}</p>
            <p className={`mt-1 truncate text-sm font-semibold ${selectedIds.length ? "text-foreground" : "text-muted-foreground"}`}>{selectedSummary}</p>
          </div>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            disabled={disabled}
            className="shrink-0 rounded-lg border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground disabled:opacity-50"
          >
            {selectedIds.length ? "Alterar" : "Selecionar"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-widest text-muted-foreground">{label}{required ? " *" : ""}</span>
        {recommendedCategory ? (
          <button type="button" onClick={() => setShowAll((current) => !current)} disabled={disabled} className="text-xs font-semibold text-next-cyan disabled:opacity-50">
            {showAll ? `Ver recomendados: ${RESPONSIBILITY_CATEGORY_LABELS[recommendedCategory]}` : "Todos elegíveis"}
          </button>
        ) : null}
      </div>

      {multiple ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2">
          {selectedProfiles.length ? selectedProfiles.map((profile, index) => (
            <span key={profile.id} className="inline-flex items-center gap-1.5 rounded-full border border-next-pink/20 bg-next-pink/10 px-2.5 py-1 text-xs text-foreground">
              {index === 0 ? <span className="font-semibold text-next-pink">Principal</span> : null}
              <span>{profile.nome}</span>
              <button type="button" onClick={() => toggleProfile(profile)} disabled={disabled} className="text-muted-foreground hover:text-foreground disabled:opacity-50" title={`Remover ${profile.nome}`}>
                <X className="h-3 w-3" />
              </button>
            </span>
          )) : <span className="text-xs text-muted-foreground">Nenhum responsável selecionado.</span>}
          <span className="ml-auto text-[11px] text-muted-foreground">{selectedIds.length} selecionado(s)</span>
        </div>
      ) : null}

      {selectedInactive || selectedUnavailable ? (
        <div className="flex items-start gap-2 rounded-xl border border-orange-500/20 bg-orange-500/10 px-3 py-2 text-xs text-orange-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{selectedInactive?.nome || "Responsável atual"}: responsável sem acesso ativo ou vínculo canônico indisponível. Selecione outra pessoa antes de salvar.</span>
        </div>
      ) : null}

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar por nome..."
          disabled={disabled || directoryQuery.isPending}
          className="w-full rounded-xl border border-border bg-secondary py-2.5 pl-9 pr-3 text-sm text-foreground focus:border-next-pink/50 focus:outline-none disabled:opacity-50"
        />
      </div>

      <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border border-border bg-secondary/40 p-2">
        {directoryQuery.isPending ? <p className="p-2 text-xs text-muted-foreground">Carregando responsáveis...</p> : null}
        {directoryQuery.isError ? <p className="p-2 text-xs text-red-400">Não foi possível carregar os responsáveis autorizados.</p> : null}
        {!directoryQuery.isPending && !directoryQuery.isError && visible.length === 0 ? (
          <p className="p-2 text-xs text-muted-foreground">
            {recommendedCategory && !showAll ? "Nenhum responsável ativo possui a categoria recomendada." : "Nenhum responsável elegível encontrado."}
          </p>
        ) : null}
        {visible.map((profile) => {
          const checked = selectedIds.includes(profile.id);
          return (
            <button
              key={profile.id}
              type="button"
              disabled={disabled}
              onClick={() => toggleProfile(profile)}
              className={`w-full rounded-lg border p-3 text-left transition disabled:opacity-50 ${checked ? "border-next-pink/40 bg-next-pink/10" : "border-border bg-card hover:border-next-cyan/30"}`}
            >
              <div className="flex items-start gap-2">
                <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-next-cyan" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{profile.nome}</p>
                  <p className="text-[11px] text-muted-foreground">{ROLE_LABELS[profile.papel] || profile.papel}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(profile.categorias_responsabilidade || []).map((category) => (
                      <span key={category} className="rounded-full border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {RESPONSIBILITY_CATEGORY_LABELS[category] || category}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2">
        {selectedIds.length ? <button type="button" onClick={() => onChange?.(multiple ? [] : "", null)} disabled={disabled} className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50">Limpar seleção</button> : <span />}
        {compact ? <button type="button" onClick={() => setExpanded(false)} disabled={disabled || (required && selectedIds.length === 0)} className="rounded-lg border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground disabled:opacity-40">Concluir</button> : null}
      </div>
    </div>
  );
}

export function ResponsibleStatus({ identity, compact = false }) {
  if (identity.unassigned) return <span className="inline-flex items-center gap-1 rounded-full border border-orange-500/20 bg-orange-500/10 px-2 py-0.5 text-orange-400">⚠ Sem responsável</span>;
  if (identity.inactive || identity.unresolved) return <span className="inline-flex items-center gap-1 rounded-full border border-orange-500/20 bg-orange-500/10 px-2 py-0.5 text-orange-300">⚠ {compact ? identity.name : `${identity.name} · sem acesso ativo`}</span>;
  return <span>{identity.name}{identity.legacy && !compact ? " · vínculo legado" : ""}</span>;
}
