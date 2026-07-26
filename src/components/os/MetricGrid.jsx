export function MetricGrid({ items, className = "" }) {
  return (
    <div className={`mb-5 grid grid-cols-2 gap-2.5 sm:mb-6 sm:gap-4 ${className}`}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-4">
          <p className="mb-0.5 break-words text-[11px] leading-tight text-muted-foreground sm:mb-1 sm:text-xs">{item.label}</p>
          <p className={`break-words text-xl font-black leading-tight sm:text-2xl ${item.color || "text-foreground"}`}>{item.value}</p>
        </div>
      ))}
    </div>
  );
}
