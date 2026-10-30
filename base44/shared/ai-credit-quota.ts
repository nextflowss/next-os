export const AI_CREDIT_QUOTA_ENV: Record<string, string> = {
  start: "NEXTOS_AI_CREDIT_QUOTA_START",
  business: "NEXTOS_AI_CREDIT_QUOTA_BUSINESS",
  pro: "NEXTOS_AI_CREDIT_QUOTA_PRO",
};

export const AI_USAGE_SCAN_LIMIT = 5_000;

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
  const limitTokens = envName ? positiveInteger(envGet(envName)) : null;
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
  const rows = await entities.EventoSistema.filter(
    { empresa_id: empresaId, entidade: "AIUsage" },
    "-data_evento",
    AI_USAGE_SCAN_LIMIT,
  );
  if (!Array.isArray(rows)) throw new Error("AI_USAGE_READ_INVALID");

  const current = rows.filter((item: any) => String(item?.data_evento || "").startsWith(month));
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

  const oldestLoaded = rows.at(-1);
  const measurementComplete = rows.length < AI_USAGE_SCAN_LIMIT
    || !String(oldestLoaded?.data_evento || "").startsWith(month);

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
