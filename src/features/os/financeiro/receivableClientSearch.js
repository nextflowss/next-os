// Busca local sobre registros ja autorizados pelo gateway financeiro do Next OS.
// Nao faz novas consultas nem modifica registros.
function normalizeName(value) {
  return String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR").trim().replace(/\s+/g, " ");
}

function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
}

export function matchesOpenReceivableClientSearch(item, query, clientsById, contractsById) {
  if (item?.natureza !== "conta_receber"
    || ["pago", "cancelado"].includes(item?.status_pagamento)
    || !(Number(item?.saldo_aberto) > 0.009)) return false;

  const typed = String(query || "").trim();
  if (!typed) return true;

  const contract = contractsById.get(String(item?.contrato_id || ""));
  const clientId = String(item?.cliente_id || contract?.cliente_id || "");
  const client = clientsById.get(clientId);

  const documentQuery = typed.replace(/^(cpf|cnpj)\s*:?\s*/i, "").trim();
  if (/^[\d.\/-]+(?:\s*[\d.\/-]+)*$/.test(documentQuery)) {
    const searchDigits = digitsOnly(documentQuery);
    if (!searchDigits) return false;
    return [client?.cpf, client?.cnpj]
      .some((document) => digitsOnly(document).includes(searchDigits) && Boolean(digitsOnly(document)));
  }

  const nameQuery = normalizeName(typed);
  return [client?.nome, client?.nome_fantasia, client?.razao_social, item?.favorecido]
    .some((name) => normalizeName(name).includes(nameQuery) && Boolean(normalizeName(name)));
}
