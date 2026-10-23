// Compactar somente as legendas visuais; o titulo integral fica acessivel.
const SHORT_METRIC_LABELS = {
  "Total de entregáveis": "Total",
  "Aguardando cliente": "Aguardando",
  "Em produção": "Produção",
  "Em atenção / risco": "Risco",
  "Com prazo vencido": "Vencidos",
  "Contratos ativos": "Ativos",
  "Com contratos": "Contratos",
  "Em proposta": "Propostas",
  "Ticket médio": "Ticket",
  "Em uso em contratos": "Em uso",
  "Visíveis no site": "Visíveis",
  "Total de registros": "Total",
};
export function MetricGrid({ items, className = "" }) {
  // Valores monetarios/longos precisam de espaco; nao forcar quatro colunas nesses casos.
  const longValues = items.some((item) => String(item.value ?? "").length > 8);
  const mobileColumns = items.length === 4 && !longValues ? "grid-cols-4"
    : items.length === 6 ? "grid-cols-3" : "grid-cols-2";
  return (
    <div data-testid="os-metric-grid" data-count={items.length}
      className={`os-metric-grid mb-3 grid ${mobileColumns} gap-1.5 sm:mb-4 sm:gap-2.5 ${className}`}>
      {items.map((item) => (
        <div key={item.label} className="os-metric-card min-w-0 rounded-lg border border-border bg-card px-1.5 py-2 sm:rounded-xl sm:px-3 sm:py-2.5"
          title={item.label}>
          <p className="mb-0.5 line-clamp-2 break-words text-[9px] leading-tight text-muted-foreground sm:text-[11px]">
            {item.shortLabel || SHORT_METRIC_LABELS[item.label] || item.label}
          </p>
          <p className={`break-words text-[clamp(0.8rem,3.3vw,1.2rem)] font-black leading-tight sm:text-xl ${item.color || "text-foreground"}`}>{item.value}</p>
        </div>
      ))}
    </div>
  );
}
