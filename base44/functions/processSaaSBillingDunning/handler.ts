import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { processSubscriptionDunning, type BillingDunningDependencies } from "../../shared/saas-billing-dunning.ts";

export type ProcessSaaSBillingDunningDependencies = BillingDunningDependencies & {
  createClient?: typeof createClientFromRequest;
};

function text(value: unknown, max = 200) {
  return String(value ?? "").trim().slice(0, max);
}

export async function handleRequest(
  request: Request,
  dependencies: ProcessSaaSBillingDunningDependencies = {},
) {
  const createClient = dependencies.createClient || createClientFromRequest;
  const base44 = createClient(request);
  try {
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: "Authentication required.", code: "UNAUTHENTICATED" }, { status: 401 });
    if (String(user.role || "").toLowerCase() !== "admin") {
      return Response.json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    if (text(body.mode, 80) !== "scheduled_saas_billing_dunning") {
      return Response.json({ error: "Invalid dunning mode.", code: "INVALID_MODE" }, { status: 400 });
    }

    const entities = base44.asServiceRole.entities;
    const rows = await entities.AssinaturaSaaS.filter({ status: "inadimplente" }, "-atualizado_em", 500).catch(() => []);
    const records = (Array.isArray(rows) ? rows : []).filter((item: any) => item?.arquivado !== true);
    const results = [];
    for (const record of records) {
      try {
        results.push({
          id: text(record?.id, 160),
          ...(await processSubscriptionDunning(base44, entities, record, dependencies)),
        });
      } catch (error) {
        results.push({
          id: text(record?.id, 160),
          processed: false,
          reason: "unexpected_error",
          error: text((error as Error)?.message, 500),
        });
      }
    }

    return Response.json({
      ok: true,
      checked: records.length,
      processed: results.filter((item: any) => item.processed === true).length,
      suspended: results.filter((item: any) => item.suspended === true).length,
      results,
    });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
