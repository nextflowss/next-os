export function approvedCycleScripts(rows: any[], cycleId: string, empresaId: string, clientId: string) {
  const text = (value: unknown) => String(value || "").trim();
  const scripts = rows.filter((item) => text(item.ciclo_mensal_id) === cycleId
    && text(item.empresa_id) === empresaId
    && (!clientId || !item.cliente_id || text(item.cliente_id) === clientId)
    && Boolean(text(item.drive_cliente_pdf_url) || (!text(item.drive_producao_pdf_url) && text(item.drive_pdf_url))));
  const approved = scripts.filter((item) => item.aprovacao_cliente_status === "aprovado"
    && !(item.ultima_revisao_em && item.aprovacao_cliente_em && new Date(item.ultima_revisao_em) > new Date(item.aprovacao_cliente_em)));
  return { submitted: scripts.length, approved: approved.length, ready: scripts.length > 0 && approved.length === scripts.length };
}