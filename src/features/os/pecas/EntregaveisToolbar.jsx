import { Plus, RefreshCw } from "lucide-react";
import { ListToolbar } from "@/components/os/ListToolbar";
import { FilterDisclosure } from "@/components/os/FilterDisclosure";

/**
 * Cabeçalho piloto para Entregáveis. Somente apresentação:
 * busca, criação, atualização e filtros continuam controlados pela página.
 */
export function EntregaveisToolbar({
  search, onSearchChange, onRefresh, isFetching = false,
  canCreate = false, onCreate, activeFilters = 0, onClearFilters, children,
  month = "", onMonthChange, monthLocked = false,
  dateFrom = "", dateTo = "", onDateFromChange, onDateToChange,
}) {
  return (
    <div className="os-deliverables-toolbar-wrapper">
      <ListToolbar title="Entregáveis" search={search} onSearchChange={onSearchChange} searchLabel="Buscar entregáveis" className="os-deliverables-toolbar"
        actions={<>
          <button type="button" onClick={onRefresh} disabled={isFetching} aria-label="Atualizar entregáveis" title="Atualizar entregáveis" className="os-toolbar-icon disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /></button>
          {canCreate ? <button type="button" onClick={onCreate} aria-label="Novo entregável" title="Novo entregável" className="os-toolbar-primary"><Plus className="h-4 w-4" /> Novo</button> : null}
        </>}
        controls={<>
          <label className="sr-only" htmlFor="entregaveis-periodo">Período dos entregáveis</label>
          <select id="entregaveis-periodo" value={month} disabled={monthLocked} onChange={(event) => onMonthChange?.(event.target.value)} className="os-compact-filter h-11 max-w-[10rem] rounded-lg border border-border bg-secondary px-2 text-xs font-semibold text-foreground disabled:opacity-60">
            {monthLocked ? <option value="todos">Contexto</option> : null}
            <option value="7d">Últimos 7 dias</option>
            <option value="15d">Últimos 15 dias</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="custom">Personalizado</option>
            <option value="todos">Todos os períodos</option>
            <option value="sem_ciclo">Sem ciclo</option>
            {/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? <option value={month}>Período do link · {month}</option> : null}
          </select>
          <FilterDisclosure activeCount={activeFilters} onClear={onClearFilters} className="os-deliverables-filter-popover relative shrink-0">{children}</FilterDisclosure>
        </>} />
      {!monthLocked && month === "custom" ? (
        <div className="mb-3 grid grid-cols-1 gap-2 rounded-xl border border-border bg-card p-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="shrink-0">De</span>
            <input aria-label="Início do período personalizado" type="date" value={dateFrom} max={dateTo || undefined}
              onChange={(event) => onDateFromChange?.(event.target.value)}
              className="h-9 min-w-0 w-full rounded-lg border border-border bg-secondary px-2 text-sm text-foreground" />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="shrink-0">Até</span>
            <input aria-label="Fim do período personalizado" type="date" min={dateFrom || undefined} value={dateTo}
              onChange={(event) => onDateToChange?.(event.target.value)}
              className="h-9 min-w-0 w-full rounded-lg border border-border bg-secondary px-2 text-sm text-foreground" />
          </label>
        </div>
      ) : null}
    </div>
  );
}
