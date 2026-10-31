export const AI_CREDIT_USD_VALUE = 0.005;

export const AI_MODEL_STANDARD_PRICING_USD_PER_MILLION: Record<string, {
  input: number;
  cachedInput: number;
  output: number;
  longContextThreshold: number;
  longInputMultiplier: number;
  longCachedInputMultiplier: number;
  longOutputMultiplier: number;
}> = {
  "gpt-6.1-sol": {
    input: 2,
    cachedInput: 0.10,
    output: 10,
    longContextThreshold: 272_000,
    longInputMultiplier: 2,
    longCachedInputMultiplier: 2,
    longOutputMultiplier: 1.5,
  },
  "gpt-5.5": {
    input: 5,
    cachedInput: 0.50,
    output: 30,
    longContextThreshold: 272_000,
    longInputMultiplier: 2,
    longCachedInputMultiplier: 2,
    longOutputMultiplier: 1.5,
  },
};

export const AI_CREDIT_QUOTA_ENV: Record<string, string> = {
  start: "NEXTOS_AI_CREDIT_QUOTA_START",
  business: "NEXTOS_AI_CREDIT_QUOTA_BUSINESS",
  pro: "NEXTOS_AI_CREDIT_QUOTA_PRO",
  pro_max: "NEXTOS_AI_CREDIT_QUOTA_PRO_MAX",
};

export const AI_CREDIT_QUOTA_DEFAULTS: Record<string, number> = {
  start: 600,
  business: 1_500,
  pro: 5_000,
  pro_max: 10_000,
};

export const AI_USAGE_PAGE_SIZE = 1_000;
export const AI_USAGE_MAX_PAGES = 20;
const LEGACY_ARRAY_COMPLETE_LIMIT = 500;

export type AIPlanCreditQuota = {
  plan: string;
  configured: boolean;
  unlimited: boolean;
  limitCredits: number | null;
};

export type AIMonthlyUsage = {
  month: string;
  calls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  aiCredits: number;
  creditMeasurementComplete: boolean;
  byModel: Record<string, {
    calls: number;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
    aiCredits: number;
    creditMeasurementComplete: boolean;
  }>;
  measurementComplete: boolean;
};

function modelPricing(modelValue: unknown) {
  const model = String(modelValue || "").trim().toLowerCase();
  if (!model) return null;
  if (model === "gpt-6.1-sol" || model.startsWith("gpt-6.1-sol-")) {
    return AI_MODEL_STANDARD_PRICING_USD_PER_MILLION["gpt-6.1-sol"];
  }
  if (model === "gpt-5.5" || model.startsWith("gpt-5.5-")) {
    return AI_MODEL_STANDARD_PRICING_USD_PER_MILLION["gpt-5.5"];
  }
  return null;
}

export function estimateAICostAndCredits(usage: {
  model?: unknown;
  inputTokens?: unknown;
  cachedInputTokens?: unknown;
  outputTokens?: unknown;
}) {
  const pricing = modelPricing(usage.model);
  if (!pricing) return null;

  const inputTokens = Math.max(0, Number(usage.inputTokens || 0));
  const cachedInputTokens = Math.min(inputTokens, Math.max(0, Number(usage.cachedInputTokens || 0)));
  const uncachedInputTokens = Math.max(0, inputTokens - cachedInputTokens);
  const outputTokens = Math.max(0, Number(usage.outputTokens || 0));
  const longContext = inputTokens > pricing.longContextThreshold;
  const inputPrice = pricing.input * (longContext ? pricing.longInputMultiplier : 1);
  const cachedInputPrice = pricing.cachedInput * (longContext ? pricing.longCachedInputMultiplier : 1);
  const outputPrice = pricing.output * (longContext ? pricing.longOutputMultiplier : 1);
  const estimatedCostUsd = (
    uncachedInputTokens * inputPrice
    + cachedInputTokens * cachedInputPrice
    + outputTokens * outputPrice
  ) / 1_000_000;
  const aiCredits = estimatedCostUsd / AI_CREDIT_USD_VALUE;

  return {
    estimatedCostUsd,
    aiCredits,
  };
}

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
    return { plan, configured: true, unlimited: true, limitCredits: null };
  }

  const envName = AI_CREDIT_QUOTA_ENV[plan];
  const configuredOverride = envName ? positiveInteger(envGet(envName)) : null;
  const defaultLimit = AI_CREDIT_QUOTA_DEFAULTS[plan] || null;
  const limitCredits = configuredOverride ?? defaultLimit;
  return {
    plan,
    configured: limitCredits !== null,
    unlimited: false,
    limitCredits,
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
  let estimatedCostUsd = 0;
  let aiCredits = 0;
  let creditMeasurementComplete = true;

  for (const item of parsed) {
    const model = String((item as any)?.model || "desconhecido");
    const estimate = Number.isFinite(Number((item as any)?.estimatedCostUsd))
      && Number.isFinite(Number((item as any)?.aiCredits))
      ? {
          estimatedCostUsd: Number((item as any).estimatedCostUsd),
          aiCredits: Number((item as any).aiCredits),
        }
      : estimateAICostAndCredits({
          model,
          inputTokens: (item as any)?.inputTokens,
          cachedInputTokens: (item as any)?.cachedInputTokens,
          outputTokens: (item as any)?.outputTokens,
        });
    const bucket = byModel[model] || {
      calls: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      aiCredits: 0,
      creditMeasurementComplete: true,
    };
    bucket.calls += 1;
    bucket.inputTokens += Number((item as any)?.inputTokens || 0);
    bucket.cachedInputTokens += Number((item as any)?.cachedInputTokens || 0);
    bucket.outputTokens += Number((item as any)?.outputTokens || 0);
    bucket.reasoningTokens += Number((item as any)?.reasoningTokens || 0);
    bucket.totalTokens += Number((item as any)?.totalTokens || 0);
    if (estimate) {
      bucket.estimatedCostUsd += estimate.estimatedCostUsd;
      bucket.aiCredits += estimate.aiCredits;
      estimatedCostUsd += estimate.estimatedCostUsd;
      aiCredits += estimate.aiCredits;
    } else {
      bucket.creditMeasurementComplete = false;
      creditMeasurementComplete = false;
    }
    byModel[model] = bucket;
  }

  return {
    month,
    calls: parsed.length,
    inputTokens: parsed.reduce((sum, item: any) => sum + Number(item?.inputTokens || 0), 0),
    cachedInputTokens: parsed.reduce((sum, item: any) => sum + Number(item?.cachedInputTokens || 0), 0),
    outputTokens: parsed.reduce((sum, item: any) => sum + Number(item?.outputTokens || 0), 0),
    reasoningTokens: parsed.reduce((sum, item: any) => sum + Number(item?.reasoningTokens || 0), 0),
    totalTokens: parsed.reduce((sum, item: any) => sum + Number(item?.totalTokens || 0), 0),
    estimatedCostUsd,
    aiCredits,
    creditMeasurementComplete,
    byModel,
    measurementComplete,
  };
}

export function buildAICreditSummary(quota: AIPlanCreditQuota, usage: AIMonthlyUsage) {
  const limit = quota.limitCredits;
  const used = Math.max(0, Number(usage.aiCredits || 0));
  const limited = quota.configured && !quota.unlimited && Number(limit) > 0;
  const remaining = limited ? Math.max(0, Number(limit) - used) : null;
  const percent = limited ? Math.min(100, Math.max(0, (used / Number(limit)) * 100)) : null;

  return {
    plan: quota.plan,
    creditQuotaConfigured: quota.configured,
    creditUnlimited: quota.unlimited,
    creditQuotaCredits: limited ? Number(limit) : null,
    creditUsedCredits: used,
    creditRemainingCredits: remaining,
    creditUsagePercent: percent,
    creditLimitReached: limited ? used >= Number(limit) : false,
    estimatedAICostUsd: usage.estimatedCostUsd,
    estimatedAICreditsUsed: usage.aiCredits,
    estimatedAICreditMeasurementComplete: usage.creditMeasurementComplete,
    measurementComplete: usage.measurementComplete,
  };
}
