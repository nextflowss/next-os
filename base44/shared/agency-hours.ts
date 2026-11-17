// Horario semanal de funcionamento por empresa. O fuso segue o padrao operacional
// ja utilizado no espelho WhatsApp do Next OS (America/Fortaleza).
export type AgencyDay = { enabled: boolean; start: string; end: string };
export type AgencyHours = { days: AgencyDay[] };

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_AGENCY_HOURS: AgencyHours = {
  days: Array.from({ length: 7 }, (_, weekday) => ({
    enabled: weekday >= 1 && weekday <= 5,
    start: "08:00",
    end: "18:00",
  })),
};

function minutes(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function validateAgencyHours(value: unknown): AgencyHours {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Informe os dias e horarios de funcionamento.");
  }
  const days = (value as { days?: unknown }).days;
  if (!Array.isArray(days) || days.length !== 7) {
    throw new Error("Informe os sete dias da semana.");
  }
  return {
    days: days.map((day: unknown, index: number) => {
      if (!day || typeof day !== "object" || Array.isArray(day)) {
        throw new Error(`Configuracao invalida para o dia ${index + 1}.`);
      }
      const input = day as Record<string, unknown>;
      if (typeof input.enabled !== "boolean" || typeof input.start !== "string" || typeof input.end !== "string"
        || !TIME_PATTERN.test(input.start) || !TIME_PATTERN.test(input.end)
        || minutes(input.start) >= minutes(input.end)) {
        throw new Error(`Confira os horarios do dia ${index + 1}. A abertura precisa ser anterior ao fechamento.`);
      }
      return { enabled: input.enabled, start: input.start, end: input.end };
    }),
  };
}

// Dados legados sem configuracao mantem exatamente a regra anterior: seg-sex, 8h-18h.
export function normalizeAgencyHours(stored: unknown): AgencyHours {
  if (!stored) return { days: DEFAULT_AGENCY_HOURS.days.map((day) => ({ ...day })) };
  try {
    const value = typeof stored === "string" ? JSON.parse(stored) : stored;
    return validateAgencyHours(value);
  } catch {
    return { days: DEFAULT_AGENCY_HOURS.days.map((day) => ({ ...day })) };
  }
}
