function text(value) {
  return String(value || "").trim();
}

function documentLast4(cliente = {}) {
  const document = text(cliente.cnpj || cliente.cpf).replace(/\D/g, "");
  return document ? document.slice(-4) : "";
}

export function buildContractClientOption(cliente = {}) {
  const name = text(cliente.nome) || "Cliente sem nome";
  const businessName = text(cliente.nome_fantasia || cliente.razao_social);
  const cityState = [text(cliente.cidade), text(cliente.estado)].filter(Boolean).join(" • ");
  const documentType = text(cliente.cnpj) ? "CNPJ" : text(cliente.cpf) ? "CPF" : "";
  const last4 = documentLast4(cliente);

  const label = businessName && businessName.toLowerCase() !== name.toLowerCase()
    ? `${name} — ${businessName}`
    : name;

  const descriptionParts = [
    documentType && last4 ? `${documentType} final ${last4}` : "",
    cityState,
    !cityState ? text(cliente.email) : "",
  ].filter(Boolean);

  return {
    value: cliente.id,
    label,
    description: descriptionParts.join(" • ") || "Sem complemento",
    keywords: [
      name,
      text(cliente.nome_fantasia),
      text(cliente.razao_social),
      text(cliente.cpf),
      text(cliente.cnpj),
      text(cliente.email),
      text(cliente.telefone_whatsapp),
      cityState,
    ].filter(Boolean),
  };
}
