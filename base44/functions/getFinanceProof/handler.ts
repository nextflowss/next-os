import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canReadResource, resolveAccessProfile } from "../../shared/nextos-access.ts";

type FinanceProofDependencies = {
  createClient?: typeof createClientFromRequest;
};

class FinanceProofError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function text(value: unknown, max = 5000) {
  return String(value ?? "").trim().slice(0, max);
}

export async function handleRequest(request: Request, deps: FinanceProofDependencies = {}) {
  const base44 = (deps.createClient || createClientFromRequest)(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new FinanceProofError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await request.json().catch(() => ({})) as Record<string, any>;
    const financeId = text(body?.financeId, 160);
    if (!financeId) throw new FinanceProofError(400, "Lançamento financeiro não informado.", "FINANCE_ID_REQUIRED");

    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    if (!access.allowed || !access.rawProfile || !canReadResource(access.rawProfile, "Financeiro")) {
      throw new FinanceProofError(403, "Acesso negado.", "FORBIDDEN");
    }
    const record = await entities.Financeiro.get(financeId).catch(() => null);
    if (!record?.id || record.arquivado === true || String(record.empresa_id || "") !== String(access.rawProfile.empresa_id || "")) {
      throw new FinanceProofError(404, "Lançamento financeiro não encontrado.", "FINANCE_NOT_FOUND");
    }

    const reference = text(record.comprovante_url, 5000);
    if (!reference) throw new FinanceProofError(404, "Este lançamento não possui comprovante.", "FINANCE_PROOF_NOT_FOUND");
    if (/^https?:\/\//i.test(reference)) return Response.json({ ok: true, url: reference, temporary: false });
    if (!reference.startsWith("base44-private:")) {
      throw new FinanceProofError(404, "Referência de comprovante inválida.", "FINANCE_PROOF_INVALID");
    }

    const fileUri = reference.slice("base44-private:".length);
    if (!fileUri) throw new FinanceProofError(404, "Referência de comprovante inválida.", "FINANCE_PROOF_INVALID");
    const signed = await base44.integrations.Core.CreateFileSignedUrl({ file_uri: fileUri, expires_in: 300 });
    const url = text(signed?.signed_url, 5000);
    if (!url) throw new FinanceProofError(502, "Não foi possível abrir o comprovante agora.", "FINANCE_PROOF_SIGN_FAILED");
    return Response.json({ ok: true, url, temporary: true, expiresIn: 300 });
  } catch (caught) {
    const error = caught instanceof FinanceProofError
      ? caught
      : new FinanceProofError(500, "Não foi possível abrir o comprovante.", "FINANCE_PROOF_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
