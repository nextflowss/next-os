const filters = { ciclo: "ciclo_mensal_id", peca: "peca_conteudo_id", cliente: "cliente_id", conversa: "conversa_id" };
const approvals = { aprovado: "Aprovado pelo cliente", ajuste_solicitado: "Ajuste solicitado", pendente: "Aguardando revisão" };
const validId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);

export function readNativeHistoryFilters(params) {
  const values = {};
  for (const [key, column] of Object.entries(filters)) {
    const entries = params.getAll(key);
    if (!entries.length) continue;
    if (entries.length !== 1 || !validId(entries[0])) return null;
    values[column] = entries[0];
  }
  return values;
}

// The service already authorizes the selected workspace in the backend and
// omits empresa_id for some roles. This projects only what this screen renders.
export function projectNativeHistory(rows, selection, empresaId) {
  if (!Array.isArray(rows) || rows.length > 500) throw Error("Invalid roteiro history response");
  const ids = new Set();
  return rows.flatMap((row) => {
    if (!row || !validId(row.id) || ids.has(row.id) || (row.empresa_id != null && row.empresa_id !== empresaId)) {
      throw Error("Unconfirmed roteiro history scope");
    }
    ids.add(row.id);
    if (row.arquivado === true || !Object.entries(selection).every(([k, v]) => row[k] === v)) return [];
    return [{
      id: row.id,
      sequence: Number.isSafeInteger(row.numero_geracao) && row.numero_geracao > 0 ? row.numero_geracao : null,
      count: Number.isSafeInteger(row.quantidade_roteiros) && row.quantidade_roteiros >= 0 ? row.quantidade_roteiros : null,
      titles: Array.isArray(row.titulos) ? row.titulos.filter((title) => typeof title === "string" && title.trim()).slice(0, 100).map((title) => title.trim().slice(0, 500)) : [],
      approval: typeof row.aprovacao_cliente_status === "string" && Object.hasOwn(approvals, row.aprovacao_cliente_status)
        ? approvals[row.aprovacao_cliente_status] : "Sem status de revisão confirmado",
    }];
  });
}

