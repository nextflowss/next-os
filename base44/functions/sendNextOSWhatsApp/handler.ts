import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canReadResource, resolveAccessProfile } from "../../shared/nextos-access.ts";

class WhatsAppRelayError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

function text(value: unknown, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

function normalizePhone(value: unknown) {
  const digits = text(value, 40).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function humanMonthRef(value: unknown) {
  const match = /^(\d{4})-(\d{2})$/.exec(text(value, 7));
  if (!match) return "deste ciclo";
  const months = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  return `${months[Number(match[2]) - 1] || match[2]} de ${match[1]}`;
}

function portalMessage(client: any, cycle: any, url: string, initialPin = "") {
  const firstName = text(client?.nome, 160).split(/\s+/)[0] || "cliente";
  return [
    `Olá, ${firstName}!`,
    "",
    "Seu Portal do Cliente da Next está disponível. Este é o seu link permanente: guarde para acompanhar todos os meses sem precisar receber um link novo.",
    "",
    `Mês atual: ${humanMonthRef(cycle?.mes_referencia)}.`,
    "",
    "No portal você pode:",
    "• acompanhar o andamento das tarefas e do mês atual;",
    "• consultar meses anteriores no histórico;",
    "• ver gravações, reuniões e publicações agendadas;",
    "• revisar roteiros, aprovar ou solicitar ajustes;",
    "• acessar entregáveis, vídeos e arquivos finais;",
    "• consultar cobranças, pagamentos e vencimentos por competência;",
    "• abrir o contrato quando precisar — ele fica oculto por padrão.",
    "",
    "Acesse seu portal:",
    url,
    ...(initialPin ? ["", `PIN de acesso: ${initialPin}`, "Guarde também este PIN: ele continua o mesmo nos próximos meses."] : ["", "Use o PIN do Portal que você já recebeu."]),
  ].join("\n");
}

export async function handleRequest(request: Request, deps: { fetchImpl?: typeof fetch; envGet?: (name: string) => string | undefined } = {}) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new WhatsAppRelayError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await request.json().catch(() => ({}));
    const cycleId = text(body?.cycleId, 120);
    const token = text(body?.token, 240);
    if (!cycleId || !token) throw new WhatsAppRelayError(400, "Ciclo ou link do portal não informado.", "WHATSAPP_PAYLOAD_INVALID");

    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false });
    if (!access.allowed || !access.rawProfile || !canReadResource(access.rawProfile, "CicloMensal")) {
      throw new WhatsAppRelayError(403, "Acesso negado.", "FORBIDDEN");
    }
    const empresaId = text(access.rawProfile.empresa_id, 120);
    const cycle = await entities.CicloMensal.get(cycleId).catch(() => null);
    if (!cycle || cycle.arquivado === true || text(cycle.empresa_id, 120) !== empresaId) {
      throw new WhatsAppRelayError(404, "Ciclo não encontrado.", "CYCLE_NOT_FOUND");
    }
    const client = await entities.Cliente.get(text(cycle.cliente_id, 120)).catch(() => null);
    if (!client || client.arquivado === true || text(client.empresa_id, 120) !== empresaId) {
      throw new WhatsAppRelayError(404, "Cliente não encontrado.", "CLIENT_NOT_FOUND");
    }
    const shares = await entities.CycleShare.filter({ token, enabled: true, empresa_id: empresaId }, "created_at", 20).catch(() => []);
    const share = Array.isArray(shares) ? shares[0] : null;
    if (!share) throw new WhatsAppRelayError(404, "Link do portal inválido.", "PORTAL_LINK_NOT_FOUND");
    const anchorCycle = await entities.CicloMensal.get(text(share.cycle_id, 120)).catch(() => null);
    const shareClientId = text(share.client_id || anchorCycle?.cliente_id, 120);
    if (shareClientId !== text(client.id, 120)) throw new WhatsAppRelayError(404, "Este link não pertence a este cliente.", "PORTAL_LINK_CLIENT_MISMATCH");

    const phone = normalizePhone(client.telefone_whatsapp);
    if (!phone) throw new WhatsAppRelayError(400, "Este cliente não possui WhatsApp cadastrado.", "CLIENT_WHATSAPP_REQUIRED");
    const envGet = deps.envGet || Deno.env.get;
    const webhookUrl = text(envGet("NEXTOS_N8N_WHATSAPP_WEBHOOK_URL"), 1000);
    const webhookSecret = text(envGet("NEXTOS_N8N_WEBHOOK_SECRET"), 1000);
    if (!webhookUrl) throw new WhatsAppRelayError(503, "A automação de WhatsApp ainda não foi configurada.", "WHATSAPP_AUTOMATION_NOT_CONFIGURED");

    const suppliedPortalUrl = text(body?.portalUrl, 1500);
    let portalUrl = "";
    try {
      const parsed = new URL(suppliedPortalUrl);
      const expectedPath = `/acompanhar/${token}`;
      if (!["https:", "http:"].includes(parsed.protocol) || parsed.pathname !== expectedPath) throw new Error("invalid portal url");
      portalUrl = parsed.toString();
    } catch {
      throw new WhatsAppRelayError(400, "URL do Portal do Cliente inválida.", "PORTAL_URL_INVALID");
    }
    const initialPin = /^\d{4}$/.test(text(body?.initialPin, 10)) ? text(body?.initialPin, 10) : "";
    const payload = {
      event: "client_portal_share",
      empresa_id: empresaId,
      cycle_id: cycleId,
      client_id: text(client.id, 120),
      client_name: text(client.nome, 180),
      phone,
      portal_url: portalUrl,
      message: portalMessage(client, cycle, portalUrl, initialPin),
      competence: text(cycle.mes_referencia, 7),
    };
    const response = await (deps.fetchImpl || fetch)(webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(webhookSecret ? { "x-nextos-webhook-secret": webhookSecret } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new WhatsAppRelayError(502, "O provedor de WhatsApp não confirmou o envio.", "WHATSAPP_RELAY_FAILED");

    const timestamp = new Date().toISOString();
    await entities.EventoSistema.create({
      empresa_id: empresaId,
      entidade: "WhatsAppNotification",
      registro_id: cycleId,
      acao: "create",
      dados_anteriores: "{}",
      dados_posteriores: JSON.stringify({ event: payload.event, client_id: payload.client_id, phone_last4: phone.slice(-4) }),
      usuario_id: text(user.id || user.email, 180),
      origem: "automacao",
      comando: "whatsapp_client_portal_sent",
      correlation_id: crypto.randomUUID(),
      causation_id: "",
      status_processamento: "nao_aplicavel",
      processado_pelo_agente: false,
      erro_processamento: "",
      data_evento: timestamp,
    }).catch(() => undefined);

    return Response.json({ ok: true, channel: "n8n_whatsapp", cycleId });
  } catch (caught) {
    const error = caught instanceof WhatsAppRelayError
      ? caught
      : new WhatsAppRelayError(500, "Não foi possível enviar pelo WhatsApp.", "WHATSAPP_SEND_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
