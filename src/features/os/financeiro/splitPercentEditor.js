// Editor de percentuais em pt-BR. Os rascunhos usam virgula; o comando financeiro
// continua recebendo os mesmos campos numericos do contrato existente.
export function percentAsText(value) {
  if (value === "" || value == null) return "";
  return String(value).replace(".", ",");
}

export function normalizePercentDraft(input) {
  const normalized = String(input ?? "").trim().replaceAll(".", ",");
  return normalized.startsWith(",") ? `0${normalized}` : normalized;
}

export function isPercentDraft(input) {
  return /^\d{0,3}(?:,\d{0,4})?$/.test(normalizePercentDraft(input));
}

export function isPercentComplete(input) {
  const value = normalizePercentDraft(input);
  return /^\d{1,3}(?:,\d{1,4})?$/.test(value);
}

export function parsePercent(input) {
  if (!isPercentComplete(input)) return 0; // Previa provisoria; formulario incompleto nao salva.
  return Number(normalizePercentDraft(input).replace(",", "."));
}

export function onPercentBlur(input) {
  const value = normalizePercentDraft(input);
  if (!value || value === ",") return "";
  const normalized = value.endsWith(",") ? value.slice(0, -1) : value;
  return isPercentComplete(normalized) ? parsePercent(normalized) : "";
}

export function numericFinancialSplit(form) {
  return {
    ...form,
    reserva_percentual: parsePercent(form.reserva_percentual),
    aliquota_imposto: parsePercent(form.aliquota_imposto),
    linhas: (form.linhas || []).map((line) => ({
      ...line, percentual: parsePercent(line.percentual),
    })),
  };
}

export function percentageDraftError(form) {
  if (!isPercentComplete(form.reserva_percentual)) return "Preencha o percentual da reserva.";
  if (!isPercentComplete(form.aliquota_imposto)) return "Preencha o percentual do imposto.";
  for (const [index, line] of (form.linhas || []).entries()) {
    if (!isPercentComplete(line.percentual)) return `Preencha a porcentagem da função ${index + 1}.`;
  }
  return "";
}
