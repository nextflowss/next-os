const MONTH_ABBR = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

function validIso(value: unknown) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").slice(0, 10));
}

function formatIso(date: Date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function addDays(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  return formatIso(new Date(Date.UTC(year, month - 1, day + days)));
}

function oneMonthEnd(startDate: string) {
  if (!validIso(startDate)) return "";
  const [year, month, day] = startDate.split("-").map(Number);
  const targetMonthStart = new Date(Date.UTC(year, month, 1));
  const targetYear = targetMonthStart.getUTCFullYear();
  const targetMonth = targetMonthStart.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  if (day > lastDay) return formatIso(new Date(Date.UTC(targetYear, targetMonth, lastDay)));
  const end = new Date(Date.UTC(targetYear, targetMonth, day));
  end.setUTCDate(end.getUTCDate() - 1);
  return formatIso(end);
}

function label(startDate: string, endDate: string) {
  const [sy, sm] = startDate.slice(0, 7).split("-").map(Number);
  const [ey, em] = endDate.slice(0, 7).split("-").map(Number);
  if (sy === ey && sm === em) {
    return new Date(Date.UTC(sy, sm - 1, 1)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  }
  if (sy === ey) return `${MONTH_ABBR[sm - 1]}/${MONTH_ABBR[em - 1]} ${sy}`;
  return `${MONTH_ABBR[sm - 1]} ${sy}/${MONTH_ABBR[em - 1]} ${ey}`;
}

export function contractPeriodAtIndex(contract: any, targetIndex: number) {
  const start = String(contract?.data_inicio || "").slice(0, 10);
  const end = String(contract?.data_fim || "").slice(0, 10);
  if (!validIso(start) || !Number.isInteger(targetIndex) || targetIndex < 0) return null;

  const duration = Number(contract?.duracao_minima_meses || 0);
  const max = Number.isInteger(duration) && duration > 0 ? Math.min(duration, 120) : 120;
  if (targetIndex >= max) return null;

  let periodStart = start;
  for (let index = 0; index <= targetIndex; index += 1) {
    let periodEnd = oneMonthEnd(periodStart);
    if (!periodEnd) return null;
    if (validIso(end) && periodEnd > end) periodEnd = end;
    if (index === targetIndex) {
      return {
        index,
        startDate: periodStart,
        endDate: periodEnd,
        monthRef: periodStart.slice(0, 7),
        label: label(periodStart, periodEnd),
      };
    }
    if (validIso(end) && periodEnd >= end) return null;
    periodStart = addDays(periodEnd, 1);
  }
  return null;
}

export function contractPeriodForDate(contract: any, targetDate: string) {
  const start = String(contract?.data_inicio || "").slice(0, 10);
  const end = String(contract?.data_fim || "").slice(0, 10);
  const target = String(targetDate || "").slice(0, 10);
  if (!validIso(start) || !validIso(target)) return null;
  if (target < start) return null;
  if (validIso(end) && target > end) return null;

  const duration = Number(contract?.duracao_minima_meses || 0);
  const max = Number.isInteger(duration) && duration > 0 ? Math.min(duration, 120) : 120;
  for (let index = 0; index < max; index += 1) {
    const period = contractPeriodAtIndex(contract, index);
    if (!period) break;
    if (target >= period.startDate && target <= period.endDate) return period;
  }
  return null;
}
