import { Search, X } from "lucide-react";

/** Layout compartilhado; filtros, consultas e permissoes continuam na pagina.
 * @param {{title: import('react').ReactNode, actions?: import('react').ReactNode, search?: string, onSearchChange?: (value:string)=>void, searchLabel?:string, controls?:import('react').ReactNode, onClearSearch?:()=>void, clearSearchLabel?:string, className?:string}} props
 */
export function ListToolbar({ title, actions = null, search = "", onSearchChange, searchLabel = "Buscar", controls = null, onClearSearch, clearSearchLabel = "Limpar busca", className = "" }) {
  const canClear = Boolean(onClearSearch || (onSearchChange && search));
  const clearSearch = onClearSearch || (() => onSearchChange?.(""));
  return (
    <header className={`os-list-toolbar mb-3 rounded-xl border border-border bg-card p-2.5 sm:p-3 ${className}`}>
      <div className="os-list-toolbar-heading flex min-w-0 items-center justify-between gap-2">
        <h1 className="min-w-0 text-lg font-black leading-tight text-foreground sm:text-xl">{title}</h1>
        {actions ? <div className="os-list-toolbar-actions flex shrink-0 items-center gap-1.5">{actions}</div> : null}
      </div>
      {onSearchChange || controls ? (
        <div className="os-list-toolbar-controls mt-2 flex min-w-0 items-center gap-2">
          {onSearchChange ? <div className="os-list-toolbar-search relative min-w-0 flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input type="search" value={search} onChange={(event) => onSearchChange(event.target.value)}
              aria-label={searchLabel} placeholder="Buscar..."
              className={`h-10 w-full min-w-0 rounded-lg border border-border bg-secondary pl-8 ${canClear ? "pr-9" : "pr-2"} text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none`} />
            {canClear ? <button type="button" onClick={clearSearch} aria-label={clearSearchLabel} className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg bg-secondary text-muted-foreground"><X className="h-4 w-4" /></button> : null}
          </div> : null}
          {controls}
        </div>
      ) : null}
    </header>
  );
}

/** Use a largura da maior opcao, sem esticar o seletor pela linha inteira. */
export function CompactFilterSelect({ value, onChange, options, label }) {
  const maxChars = Math.max(5, ...options.map((item) => item.label.length));
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}
      style={{ width: `${maxChars + 4}ch`, maxWidth: "56%" }}
      className="os-compact-filter h-10 min-w-0 shrink-0 rounded-lg border border-border bg-card pl-2 pr-6 text-xs font-semibold text-foreground">
      {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
  );
}
