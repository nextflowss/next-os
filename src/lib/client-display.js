function clean(value) {
  return String(value || "").trim();
}

function comparable(value) {
  return clean(value).toLocaleLowerCase("pt-BR");
}

// Nome de comunicação: nunca utilizar razão social ou fantasia como pessoa física.
export function clientPortalGreetingName(client) {
  const cleanName = (value) => clean(value).replace(/\s+/g, " ").slice(0, 240);
  if (client?.tipo_pessoa !== "pj") return cleanName(client?.nome).split(" ")[0] || "cliente";
  const key = (value) => cleanName(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const companies = [client.razao_social, client.nome_fantasia].map(key);
  for (const value of [client.representante_legal_nome, client.nome]) {
    const name = cleanName(value);
    if (name.split(" ").length >= 2 && !companies.includes(key(name))) return name;
  }
  return "cliente";
}

/**
 * Nome operacional do cliente no Next OS.
 * Quando existe nome fantasia, ele vem primeiro para facilitar a identificação
 * da operação, mas o nome do contratante continua visível junto.
 */
export function clientDisplayName(client, fallback = "Cliente") {
  const personName = clean(client?.nome);
  const fantasyName = clean(client?.nome_fantasia);
  const legalName = clean(client?.razao_social);

  if (fantasyName && personName && comparable(fantasyName) !== comparable(personName)) {
    return `${fantasyName} · ${personName}`;
  }

  return fantasyName || personName || legalName || fallback;
}

export function clientDisplayAliases(client) {
  return [client?.nome_fantasia, client?.nome, client?.razao_social]
    .map(clean)
    .filter(Boolean);
}
