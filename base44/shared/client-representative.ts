// Nomes para comunicação e sugestão de signatário, não prova de representação legal.
function clean(value: unknown) { return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 240); }
function comparable(value: unknown) { return clean(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR"); }
function personCandidate(value: unknown, companies: unknown[]) {
  const name = clean(value);
  if (!name || name.split(" ").length < 2 || companies.some((item) => comparable(item) === comparable(name))) return "";
  return name;
}
export function registeredRepresentative(client: any) {
  if (client?.tipo_pessoa !== "pj") return "";
  const companies = [client.razao_social, client.nome_fantasia];
  return personCandidate(client.representante_legal_nome, companies) || personCandidate(client.nome, companies);
}
export function portalGreetingName(client: any) {
  if (client?.tipo_pessoa === "pj") return registeredRepresentative(client) || "cliente";
  return clean(client?.nome).split(" ")[0] || "cliente";
}
export function suggestedContractSigner(client: any, party: any) {
  if (client?.tipo_pessoa === "pj" || party?.tipo_pessoa === "pj") {
    const companies = [client?.razao_social, client?.nome_fantasia, party?.nome_legal, party?.nome_fantasia];
    const currentName = client?.tipo_pessoa === "pj" ? registeredRepresentative(client) : "";
    return personCandidate(currentName, companies) || personCandidate(party?.representante_legal_nome, companies);
  }
  return clean(party?.nome_legal || client?.nome);
}
