function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) return null;
  return { year, month: month - 1, day };
}

function formatIsoDate(date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

export function calculateContractEndDate(startDate, durationMonths) {
  const start = parseIsoDate(startDate);
  const months = Number(durationMonths);
  if (!start || !Number.isInteger(months) || months <= 0) return "";

  const targetMonthStart = new Date(Date.UTC(start.year, start.month + months, 1));
  const targetYear = targetMonthStart.getUTCFullYear();
  const targetMonth = targetMonthStart.getUTCMonth();
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();

  // Período inclusivo: 01/05 + 6 meses termina em 31/10.
  // Se o mesmo dia não existir no mês-alvo (ex.: 31/01 + 1 mês),
  // usa o último dia disponível desse mês.
  if (start.day > lastDayOfTargetMonth) {
    return formatIsoDate(new Date(Date.UTC(targetYear, targetMonth, lastDayOfTargetMonth)));
  }

  const exclusiveEnd = new Date(Date.UTC(targetYear, targetMonth, start.day));
  exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() - 1);
  return formatIsoDate(exclusiveEnd);
}
