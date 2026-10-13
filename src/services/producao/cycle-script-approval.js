const text = (value) => String(value || "").trim();

export function getCycleScriptApproval(generations = [], cycleId = "", clientId = "", empresaId = "") {
  const scripts = generations.filter((item) => cycleId && text(item.ciclo_mensal_id) === cycleId
    && (!clientId || !item.cliente_id || text(item.cliente_id) === clientId)
    && (!empresaId || text(item.empresa_id) === empresaId)
    && Boolean(text(item.drive_cliente_pdf_url) || (!text(item.drive_producao_pdf_url) && text(item.drive_pdf_url))));
  const approved = scripts.filter((item) => item.aprovacao_cliente_status === "aprovado"
    && !(item.ultima_revisao_em && item.aprovacao_cliente_em && new Date(item.ultima_revisao_em) > new Date(item.aprovacao_cliente_em)));
  const ready = scripts.length > 0 && approved.length === scripts.length;
  const missing = ready ? [] : [!scripts.length
    ? "Salvar o PDF Cliente do roteiro deste ciclo e obter a aprovação no Portal"
    : `Aguardar aprovação da versão atual dos roteiros no Portal (${approved.length}/${scripts.length})`];
  return { scripts, approved, ready, missing };
}