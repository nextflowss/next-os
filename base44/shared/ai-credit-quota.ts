export const AI_CREDIT_QUOTA_ENV: Record<string, string> = {
  start: "NEXTOS_AI_CREDIT_QUOTA_START",
  business: "NEXTOS_AI_CREDIT_QUOTA_BUSINESS",
  pro: "NEXTOS_AI_CREDIT_QUOTA_PRO",
};

export const AI_CREDIT_QUOTA_DEFAULTS: Record<string, number> = {
  start: 100_000,
  business: 500_000,
  pro: 2_000_000,
};

export const AI_USAGE_PAGE_SIZE = 1_000;
export const AI_USAGE_MAX_PAGES = 20;
const LEGACY_ARRAY_COMPLETE_LIMIT = 500;

export type AIPlanCreditQuota = {
  plan: string;
  configured: boolean;
  unlimited: boolean;
  limitTokens: number | null;
};

export type AIMonthlyUsage = {
  month: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  byModel: Record<string, { calls: number; inputTokens: number; outputTokens: number; totalTokens: number }>;
  measurementComplete: boolean;
};

function normalizedPlan(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function positiveInteger(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function resolveAIPlanCreditQuota(
  planValue: unknown,
  envGet: (name: string) => string | undefined,
): AIPlanCreditQuota {
  const plan = normalizedPlan(planValue) || "business";
  if (plan === "interno") {
    return { plan, configured: true, unlimited: true, limitTokens: null };
  }

  const envName = AI_CREDIT_QUOTA_ENV[plan];
  const configuredOverride = envName ? positiveInteger(envGet(envName)) : null;
  const defaultLimit = AI_CREDIT_QUOTA_DEFAULTS[plan] || null;
  const limitTokens = configuredOverride ?? defaultLimit;
  return {
    plan,
    configured: limitTokens !== null,
    unlimited: false,
    limitTokens,
  };
}

function parseUsagePayload(item: any) {
  try {
    const parsed = JSON.parse(String(item?.dados_posteriores || "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function readAIMonthlyUsage(
  entities: any,
  empresaId: string,
  month = new Date().toISOString().slice(0, 7),
): Promise<AIMonthlyUsage> {
  const current: any[] = [];
  let cursor = "";
  let measurementComplete = false;

  for (let pageIndex = 0; pageIndex < AI_USAGE_MAX_PAGES; pageIndex += 1) {
    const page = await entities.EventoSistema.filter(
      { empresa_id: empresaId, entidade: "AIUsage" },
      {
        sort: "-data_evento",
        limit: AI_USAGE_PAGE_SIZE,
        fields: ["data_evento", "dados_posteriores"],
        ...(cursor ? { cursor } : {}),
      },
    );

    // Compatibilidade com mocks/SDK legado que retornam array diretamente.
    if (Array.isArray(page)) {
      current.push(...page.filter((item: any) => String(item?.data_evento || "").startsWith(month)));
      const oldestLoaded = page.at(-1);
      measurementComplete = page.length < LEGACY_ARRAY_COMPLETE_LIMIT
        || !String(oldestLoaded?.data_evento || "").startsWith(month);
      break;
    }

    const items = Array.isArray(page?.items) ? page.items : null;
    if (!items) throw new Error("AI_USAGE_READ_INVALID");

    for (const item of items) {
      const eventMonth = String(item?.data_evento || "").slice(0, 7);
      if (eventMonth === month) current.push(item);
    }

    const crossedMonthBoundary = items.some((item: any) => {
      const eventMonth = String(item?.data_evento || "").slice(0, 7);
      return eventMonth && eventMonth < month;
    });
    if (crossedMonthBoundary || page?.has_more !== true) {
      measurementComplete = true;
      break;
    }

    cursor = String(page?.next_cursor || "");
    if (!cursor) break;
  }

  const parsed = current.map(parseUsagePayload);
  const byModel: AIMonthlyUsage["byModel"] = {};

  for (const item of parsed) {
    const model = String((item as any)?.model || "desconhecido");
    const bucket = byModel[model] || { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    bucket.calls += 1;
    bucket.inputTokens += Number((item as any)?.inputTokens || 0);
    bucket.outputTokens += Number((item as any)?.outputTokens || 0);
    bucket.totalTokens += Number((item as any)?.totalTokens || 0);
    byModel[model] = bucket;
  }

  return {
    month,
    calls: parsed.length,
    inputTokens: parsed.reduce((sum, item: any) => sum + Number(item?.inputTokens || 0), 0),
    outputTokens: parsed.reduce((sum, item: any) => sum + Number(item?.outputTokens || 0), 0),
    totalTokens: parsed.reduce((sum, item: any) => sum + Number(item?.totalTokens || 0), 0),
    byModel,
    measurementComplete,
  };
}

export function buildAICreditSummary(quota: AIPlanCreditQuota, usage: AIMonthlyUsage) {
  const limit = quota.limitTokens;
  const used = Math.max(0, Number(usage.totalTokens || 0));
  const limited = quota.configured && !quota.unlimited && Number(limit) > 0;
  const remaining = limited ? Math.max(0, Number(limit) - used) : null;
  const percent = limited ? Math.min(100, Math.max(0, (used / Number(limit)) * 100)) : null;

  return {
    plan: quota.plan,
    creditQuotaConfigured: quota.configured,
    creditUnlimited: quota.unlimited,
    creditQuotaTokens: limited ? Number(limit) : null,
    creditUsedTokens: used,
    creditRemainingTokens: remaining,
    creditUsagePercent: percent,
    creditLimitReached: limited ? used >= Number(limit) : false,
    measurementComplete: usage.measurementComplete,
  };
}
