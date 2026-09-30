function clean(value) {
  return String(value || "").trim();
}

function comparable(value) {
  return clean(value).toLocaleLowerCase("pt-BR");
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
