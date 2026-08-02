import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

const PUBLIC_FIELDS = new Set([
  "nome",
  "email",
  "telefone_whatsapp",
  "instagram",
  "site",
  "investe_em_marketing",
  "faturamento_mensal",
]);

export type CapturePublicLeadDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  uuid?: () => string;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: CapturePublicLeadDependencies = {
  createClient: createClientFromRequest,
};

class PublicLeadError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function requiredText(value: unknown, field: string, maxLength: number) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > maxLength) {
    throw new PublicLeadError(400, `Campo público inválido: ${field}.`, "INVALID_PUBLIC_LEAD");
  }
  return normalized;
}

function optionalText(value: unknown, maxLength: number) {
  const normalized = String(value || "").trim();
  if (normalized.length > maxLength) {
    throw new PublicLeadError(400, "Um campo público excedeu o limite permitido.", "INVALID_PUBLIC_LEAD");
  }
  return normalized;
}

function normalizePayload(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new PublicLeadError(400, "Cadastro inválido.", "INVALID_PUBLIC_LEAD");
  }
  const record = payload as Record<string, unknown>;
  const forbidden = Object.keys(record).find((field) => !PUBLIC_FIELDS.has(field));
  if (forbidden) {
    throw new PublicLeadError(400, "O cadastro contém um campo não permitido.", "PUBLIC_FIELD_NOT_ALLOWED");
  }
  const email = requiredText(record.email, "email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new PublicLeadError(400, "E-mail inválido.", "INVALID_PUBLIC_LEAD");
  }
  return {
    nome: requiredText(record.nome, "nome", 160),
    email,
    telefone_whatsapp: requiredText(record.telefone_whatsapp, "telefone_whatsapp", 40),
    instagram: optionalText(record.instagram, 160),
    site: optionalText(record.site, 500),
    investe_em_marketing: optionalText(record.investe_em_marketing, 120),
    faturamento_mensal: optionalText(record.faturamento_mensal, 120),
    status: "lead",
    origem: "quiz_site_next",
    origem_detalhada: "site_next_quero_saber_mais",
    duplicidade_sinalizada: false,
    arquivado: false,
  };
}

export async function handleRequest(req: Request, deps: CapturePublicLeadDependencies = defaultDependencies) {
  const base44 = deps.createClient(req);
  const now = deps.now || (() => new Date());
  const uuid = deps.uuid || (() => crypto.randomUUID());
  try {
    const body = await req.json().catch(() => null);
    const payload = normalizePayload(body);
    const entities = base44.asServiceRole.entities;
    const created = await entities.Cliente.create(payload);
    const timestamp = now().toISOString();
    let auditRecorded = true;
    try {
      await entities.EventoSistema.create({
        entidade: "Cliente",
        registro_id: String(created.id),
        acao: "create",
        dados_anteriores: "{}",
        dados_posteriores: JSON.stringify({ operacao: "captura_publica", resultado: "sucesso", timestamp }),
        usuario_id: "public-anonymous",
        origem: "funcao_backend",
        comando: "capture_public_lead",
        correlation_id: uuid(),
        status_processamento: "nao_aplicavel",
        processado_pelo_agente: false,
        data_evento: timestamp,
      });
    } catch {
      auditRecorded = false;
      deps.log?.({ function: "capturePublicLead", status: 201, code: "AUDIT_WRITE_FAILED" });
    }
    return Response.json({ accepted: true, id: String(created.id), auditRecorded }, { status: 201 });
  } catch (caught) {
    const error = caught instanceof PublicLeadError
      ? caught
      : new PublicLeadError(503, "Não foi possível concluir o cadastro agora.", "PUBLIC_LEAD_UNAVAILABLE");
    deps.log?.({ function: "capturePublicLead", status: error.status, code: error.code });
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
