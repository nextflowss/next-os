import { ChevronDown, SlidersHorizontal, X } from "lucide-react";

export function FilterDisclosure({ children, activeCount = 0, onClear, label = "Filtros", className = "" }) {
  return (
    <details className={`group rounded-xl border border-border bg-card ${className}`}>
      <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-1.5 text-xs font-semibold text-foreground/80 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-next-cyan" />
          {label}
          {activeCount > 0 ? (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-next-pink px-1.5 py-0.5 text-[10px] font-bold text-white">
              {activeCount}
            </span>
          ) : null}
        </span>
        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-border p-3">
        {children}
        {activeCount > 0 && onClear ? (
          <div className="mt-3 flex justify-end">
            <button type="button" onClick={onClear} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted-foreground transition hover:bg-secondary hover:text-foreground">
              <X className="h-3.5 w-3.5" /> Limpar filtros
            </button>
          </div>
        ) : null}
      </div>
    </details>
  );
}
