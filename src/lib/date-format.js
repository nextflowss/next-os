export function formatDateBR(value, fallback = "—") {
  if (!value) return fallback;
  const text = String(value).trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text || fallback;
  return parsed.toLocaleDateString("pt-BR");
}

export function formatDateTimeBR(value, fallback = "—") {
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return formatDateBR(value, fallback);
  return `${parsed.toLocaleDateString("pt-BR")} ${parsed.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}
