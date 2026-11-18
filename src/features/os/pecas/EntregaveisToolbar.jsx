import { Plus, RefreshCw, Search } from "lucide-react";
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
    <header className="os-deliverables-toolbar relative mb-3 rounded-xl border border-border bg-card px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
        <h1 className="mr-auto shrink-0 text-lg font-black text-foreground sm:text-xl">Entregáveis</h1>

        <div className="order-2 flex shrink-0 items-center gap-1.5 lg:order-3">
          <button type="button" onClick={onRefresh} disabled={isFetching} aria-label="Atualizar entregáveis" title="Atualizar entregáveis"
            className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-sm text-foreground transition hover:opacity-80 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            <span className="hidden 2xl:inline">Atualizar</span>
          </button>
          {canCreate ? (
            <button type="button" onClick={onCreate} aria-label="Novo entregável" title="Novo entregável"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-next-pink px-3 text-sm font-semibold text-white hover:bg-next-pink/90">
              <Plus className="h-4 w-4" /> Novo
            </button>
          ) : null}
        </div>

        <div className="order-3 flex w-full min-w-0 items-center gap-2 lg:order-2 lg:w-auto lg:flex-1">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input aria-label="Buscar entregáveis" value={search} onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Buscar..." type="search"
              className="h-9 w-full rounded-lg border border-border bg-secondary pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none" />
          </div>
          <label className="sr-only" htmlFor="entregaveis-periodo">Período dos entregáveis</label>
          <select id="entregaveis-periodo" value={month} disabled={monthLocked} onChange={(event) => onMonthChange?.(event.target.value)}
            className="h-9 max-w-[10rem] shrink-0 rounded-lg border border-border bg-secondary px-1.5 text-xs font-semibold text-foreground disabled:opacity-60">
            {monthLocked ? <option value="todos">Contexto</option> : null}
            <option value="7d">Últimos 7 dias</option>
            <option value="15d">Últimos 15 dias</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="custom">Personalizado</option>
            <option value="todos">Todos os períodos</option>
            <option value="sem_ciclo">Sem ciclo</option>
            {/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? (
              <option value={month}>Período do link · {month}</option>
            ) : null}
          </select>
          <FilterDisclosure activeCount={activeFilters} onClear={onClearFilters}
            className="os-deliverables-filter-popover relative shrink-0">
            {children}
          </FilterDisclosure>
        </div>
      </div>
      {!monthLocked && month === "custom" ? (
        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-border pt-3 sm:grid-cols-2">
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
    </header>
  );
}
