// Lista de favorecidos somente para a interface do Simulador.
// O backend de Usuarios valida a empresa e devolve perfis publicos autorizados.
// A simulação financeira continua salvando apenas o nome ("profissional").
const ROLE_LABELS = {
  admin: "Admin",
  producao: "Produção",
  comercial: "Comercial",
  financeiro: "Financeiro",
};

export function selectableSplitPayees(directory) {
  if (!Array.isArray(directory)) return [];
  const seenAccounts = new Set();
  return directory
    .filter((profile) => (
      profile?.status === "ativo"
      && profile?.arquivado !== true
      && String(profile?.id || "").trim()
      && String(profile?.user_id || "").trim()
      && String(profile?.nome || "").trim()
    ))
    .filter((profile) => {
      // Um mesmo acesso Base44 nao pode aparecer repetido por registros legados.
      const account = String(profile.user_id).trim();
      if (seenAccounts.has(account)) return false;
      seenAccounts.add(account);
      return true;
    })
    .map((profile) => ({
      id: String(profile.id).trim(),
      nome: String(profile.nome).trim(),
      papel: String(profile.papel || "").trim(),
      label: ROLE_LABELS[String(profile.papel || "").trim()] || "Equipe",
    }))
    .sort((left, right) =>
      left.nome.localeCompare(right.nome, "pt-BR")
      || left.label.localeCompare(right.label, "pt-BR")
      || left.id.localeCompare(right.id));
}

// Se dois perfis ativos tiverem exatamente o mesmo nome, nao adivinhar
// a identidade a partir de um registro salvo que contem apenas o nome.
export function findUniqueSplitPayee(name, directory) {
  const savedName = String(name || "").trim();
  if (!savedName) return null;
  const matches = (directory || []).filter((profile) => profile.nome === savedName);
  return matches.length === 1 ? matches[0] : null;
}
