import { useState } from "react";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// O painel fica em um portal: abrir filtros nao altera a altura da pagina.
export function FilterDisclosure({ children, activeCount = 0, onClear, label = "Filtros", className = "" }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={`os-filter-trigger inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground ${className}`}>
          <SlidersHorizontal aria-hidden="true" className="h-4 w-4 text-next-cyan" />
          {label}
          {activeCount > 0 ? <span aria-label={`${activeCount} filtros ativos`} className="rounded-full bg-next-pink px-1.5 py-0.5 text-[10px] font-bold text-white">{activeCount}</span> : null}
          <ChevronDown aria-hidden="true" className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} collisionPadding={12} aria-label={label}
        className="os-filter-popover z-[150] w-[min(24rem,calc(100vw-1.5rem))] max-h-[min(70dvh,var(--radix-popover-content-available-height))] overflow-y-auto rounded-xl border-border bg-card p-3 text-foreground shadow-xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-xs font-bold">{label}</span>
          <button type="button" onClick={() => setOpen(false)} aria-label="Fechar filtros" className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-secondary"><X className="h-4 w-4" /></button>
        </div>
        {children}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2">
          {activeCount > 0 && onClear ? <button type="button" onClick={onClear} aria-label="Limpar filtros" className="min-h-9 rounded-lg px-2 text-xs text-muted-foreground hover:bg-secondary">Limpar</button> : <span />}
          <button type="button" onClick={() => setOpen(false)} className="min-h-9 rounded-lg bg-secondary px-3 text-xs font-semibold">OK</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
