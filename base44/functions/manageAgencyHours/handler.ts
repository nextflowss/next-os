import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { normalizeAgencyHours, validateAgencyHours } from "../../shared/agency-hours.ts";

type Dependencies = {
  createClient?: (request: Request) => any;
  resolveProfile?: typeof resolveAccessProfile;
};

export async function handleRequest(request: Request, dependencies: Dependencies = {}) {
  const base44 = (dependencies.createClient || createClientFromRequest)(request);
  try {
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: "Entre novamente no Next OS.", code: "UNAUTHORIZED" }, { status: 401 });

    const body = await request.json().catch(() => ({})) as Record<string, any>;
    const operation = String(body?.operation || "");
    if (!["get", "save"].includes(operation)) {
      return Response.json({ error: "Operacao invalida.", code: "INVALID_OPERATION" }, { status: 400 });
    }

    const entities = base44.asServiceRole.entities;
    const access = await (dependencies.resolveProfile || resolveAccessProfile)(user, entities, {
      allowBootstrap: false,
      touchLastAccess: false,
      empresaId: String(body?.empresaId || "").slice(0, 160),
    });
    if (!access?.allowed || !access.rawProfile || normalizeRole(access.rawProfile.papel) !== "admin") {
      return Response.json({ error: "Somente administradores da empresa podem alterar os horarios.", code: "FORBIDDEN" }, { status: 403 });
    }
    const empresaId = String(access.rawProfile.empresa_id || "");
    const company = empresaId ? await entities.Empresa.get(empresaId).catch(() => null) : null;
    if (!company || company.id !== empresaId || company.arquivado === true || company.status !== "ativa") {
      return Response.json({ error: "Empresa nao encontrada ou inativa.", code: "COMPANY_INACTIVE" }, { status: 404 });
    }

    if (operation === "get") {
      return Response.json({ ok: true, hours: normalizeAgencyHours(company.horarios_funcionamento) });
    }

    let valid;
    try { valid = validateAgencyHours(body?.hours); }
    catch (error) {
      return Response.json({ error: (error as Error).message, code: "INVALID_HOURS" }, { status: 400 });
    }
    const serialized = JSON.stringify(valid);
    if (String(company.horarios_funcionamento || "") !== serialized) {
      await entities.Empresa.update(empresaId, { horarios_funcionamento: serialized });
    }
    return Response.json({ ok: true, hours: valid });
  } catch {
    return Response.json({ error: "Nao foi possivel consultar ou salvar o horario da agencia.", code: "AGENCY_HOURS_FAILED" }, { status: 503 });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) { return handleRequest(request); }
