export function MetricGrid({ items, className = "" }) {
  return (
    <div className={`mb-4 grid grid-cols-2 gap-2 sm:mb-5 sm:gap-2.5 ${className}`}>
      {items.map((item) => (
        <div key={item.label} className="os-metric-card min-w-0 rounded-xl border border-border bg-card px-3 py-2.5">
          <p className="mb-0.5 break-words text-[10px] leading-tight text-muted-foreground sm:text-[11px]">{item.label}</p>
          <p className={`break-words text-lg font-black leading-tight sm:text-xl ${item.color || "text-foreground"}`}>{item.value}</p>
        </div>
      ))}
    </div>
  );
}
