import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

const PUBLIC_FIELDS = new Set([
  "nome",
  "email",
  "telefone_whatsapp",
  "instagram",
  "site",
  "necessidade_principal",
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

function safeText(value: unknown, maxLength: number) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

async function platformCompany(base44: any) {
  const rows = await base44.asServiceRole.entities.Empresa.filter({ is_plataforma: true, status: "ativa" }, "-created_date", 5);
  const company = Array.isArray(rows) ? rows[0] : null;
  if (!company?.id) throw new PublicLeadError(503, "Não foi possível concluir o atendimento agora.", "PLATFORM_COMPANY_UNAVAILABLE");
  return company;
}

async function sendContact(base44: any, body: Record<string, unknown>) {
  if (safeText(body.website, 200)) {
    return Response.json({ sent: true }, { status: 200 });
  }

  const nome = safeText(body.nome, 160);
  const email = safeText(body.email, 254).toLowerCase();
  const mensagem = safeText(body.mensagem, 5000);
  if (nome.length < 2 || !isValidEmail(email) || mensagem.length < 5) {
    throw new PublicLeadError(400, "Preencha nome, e-mail e mensagem corretamente.", "INVALID_CONTACT_FORM");
  }

  const company = await platformCompany(base44);
  const configs = await base44.asServiceRole.entities.AppConfig.filter({ empresa_id: String(company.id) }, "-updated_date", 20);
  const config = configs.find((item: Record<string, unknown>) => item.config_key === "next_legal_contracting_party")
    || configs.find((item: Record<string, unknown>) => isValidEmail(safeText(item.email, 254)));
  const recipient = safeText(config?.email, 254).toLowerCase();
  if (!isValidEmail(recipient)) {
    throw new PublicLeadError(503, "Não foi possível enviar sua mensagem agora.", "CONTACT_RECIPIENT_NOT_CONFIGURED");
  }

  const safeName = escapeHtml(nome);
  const safeEmail = escapeHtml(email);
  const safeMessage = escapeHtml(mensagem).replaceAll("\n", "<br />");
  await base44.asServiceRole.integrations.Core.SendEmail({
    to: recipient,
    subject: `Novo contato pelo site — ${nome}`,
    body: `<h2>Novo contato pelo site da Next</h2><p><strong>Nome:</strong> ${safeName}</p><p><strong>E-mail:</strong> ${safeEmail}</p><p><strong>Mensagem:</strong><br />${safeMessage}</p>`,
    from_name: "Next",
  });

  let confirmationSent = false;
  try {
    await base44.asServiceRole.integrations.Core.SendEmail({
      to: email,
      subject: "Recebemos sua mensagem — Next",
      body: `<p>Olá, ${safeName}.</p><p>Recebemos sua mensagem e nossa equipe responderá em breve.</p><p><strong>Sua mensagem:</strong><br />${safeMessage}</p>`,
      from_name: "Next",
    });
    confirmationSent = true;
  } catch {
    confirmationSent = false;
  }

  return Response.json({ sent: true, confirmationSent }, { status: 200 });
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
    necessidade_principal: requiredText(record.necessidade_principal, "necessidade_principal", 160),
    investe_em_marketing: optionalText(record.investe_em_marketing, 120),
    faturamento_mensal: optionalText(record.faturamento_mensal, 120),
    status: "lead",
    origem: "quiz_site_next",
    origem_detalhada: "site_next_quero_saber_mais",
    duplicidade_sinalizada: false,
  };
}

export async function handleRequest(req: Request, deps: CapturePublicLeadDependencies = defaultDependencies) {
  const base44 = deps.createClient(req);
  const now = deps.now || (() => new Date());
  const uuid = deps.uuid || (() => crypto.randomUUID());
  let operation: "lead" | "contact" = "lead";
  try {
    const body = await req.json().catch(() => null);
    if (
      body
      && typeof body === "object"
      && !Array.isArray(body)
      && (body as Record<string, unknown>).operation === "contact"
    ) {
      operation = "contact";
      return await sendContact(base44, body as Record<string, unknown>);
    }
    const payload = normalizePayload(body);
    const entities = base44.asServiceRole.entities;
    const company = await platformCompany(base44);
    const empresaId = String(company.id);
    const created = await entities.Cliente.create({ ...payload, empresa_id: empresaId });
    const timestamp = now().toISOString();
    let auditRecorded = true;
    try {
      await entities.EventoSistema.create({
        empresa_id: empresaId,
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
      : operation === "contact"
        ? new PublicLeadError(503, "Não foi possível enviar sua mensagem agora.", "CONTACT_EMAIL_UNAVAILABLE")
        : new PublicLeadError(503, "Não foi possível concluir seu cadastro agora.", "PUBLIC_LEAD_UNAVAILABLE");
    deps.log?.({ function: "capturePublicLead", status: error.status, code: error.code });
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
