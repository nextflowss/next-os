export function humanMonth(value) {
  const [year, month] = String(value || "").split("-");
  if (!year || !month) return value || "";
  const date = new Date(Number(year), Number(month) - 1, 1);
  const monthName = date.toLocaleDateString("pt-BR", { month: "long" });
  return `${monthName} ${year}`;
}

export function cyclePeriodLabel(value, dueDate = "") {
  const [year, month] = String(value || "").split("-").map(Number);
  if (!year || !month) return value || "";
  const due = /^(\d{4})-(\d{2})/.exec(String(dueDate || ""));
  if (!due) return humanMonth(value);
  const dueYear = Number(due[1]);
  const dueMonth = Number(due[2]);
  if (dueYear === year && dueMonth === month) return humanMonth(value);
  const abbreviations = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  if (dueYear === year) return `${abbreviations[month - 1]}/${abbreviations[dueMonth - 1]} ${year}`;
  return `${abbreviations[month - 1]} ${year}/${abbreviations[dueMonth - 1]} ${dueYear}`;
}

export function historyMonth(value, dueDate = "") {
  return cyclePeriodLabel(value, dueDate);
}

export function formatCurrency(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value || 0));
}

export function competencyLabel(value) {
  return humanMonth(value || "").replace(/^./, (letter) => letter.toUpperCase());
}

export function formatBrazilDocument(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 11) {
    return { label: "CPF", value: digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") };
  }
  if (digits.length === 14) {
    return { label: "CNPJ", value: digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") };
  }
  return { label: "CNPJ/CPF", value: String(value || "").trim() };
}

export function compactScheduleTitle(item, clientName = "") {
  const title = String(item?.title || "").trim();
  if (!title) return "";
  const normalized = title.toLocaleLowerCase("pt-BR");
  const client = String(clientName || "").trim().toLocaleLowerCase("pt-BR");
  if (/^grava[cç][aã]o\s*[·\-:]\s*cliente$/i.test(title)) return "";
  if (["gravação", "publicação", "reunião", "visita", "agendamento"].includes(normalized)) return "";
  if (client && normalized === client) return "";
  return title;
}

export function scriptApprovalMeta(status) {
  if (status === "aprovado") return { label: "Aprovado", className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" };
  if (status === "ajuste_solicitado") return { label: "Ajuste solicitado", className: "border-amber-400/25 bg-amber-400/10 text-amber-200" };
  return { label: "Aguardando aprovação", className: "border-next-cyan/25 bg-next-cyan/10 text-next-cyan" };
}

export function portalRelativeDate(value) {
  const parsed = Date.parse(String(value || ""));
  if (!Number.isFinite(parsed)) return "";
  const minutes = Math.floor(Math.max(0, Date.now() - parsed) / 60000);
  if (minutes < 1) return "Agora";
  if (minutes < 60) return `Há ${minutes}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Há ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `Há ${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `Há ${months}m`;
  return `Há ${Math.floor(months / 12)}a`;
}
