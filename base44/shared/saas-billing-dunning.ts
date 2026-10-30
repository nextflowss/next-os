import {
  activeWhatsAppConnection,
  decryptConnectionToken,
  normalizeWhatsAppPhone,
  uazapiJson,
  waText,
} from "./whatsapp-uazapi.ts";

export type DunningStage = "nenhuma" | "d0" | "d3" | "d5" | "d7";

const STAGE_ORDER: Record<DunningStage, number> = {
  nenhuma: 0,
  d0: 1,
  d3: 2,
  d5: 3,
  d7: 4,
};

export type BillingDunningDependencies = {
  now?: Date;
  envGet?: (name: string) => string | undefined;
  fetchImpl?: typeof fetch;
  sendEmail?: (payload: { to: string; subject: string; body: string; from_name: string }) => Promise<unknown>;
  sendWhatsApp?: (payload: Record<string, any>) => Promise<Record<string, any>>;
};

function text(value: unknown, max = 1200) {
  return String(value ?? "").trim().slice(0, max);
}

function normalizeEmail(value: unknown) {
  return text(value, 254).toLowerCase();
}

function validHttps(value: unknown) {
  const url = text(value, 1800);
  return /^https:\/\//i.test(url) ? url : "";
}

function escapeHtml(value: unknown) {
  return text(value, 2000)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatMoney(cents: unknown) {
  const value = Number(cents || 0);
  if (!Number.isFinite(value) || value <= 0) return "";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value / 100);
}

function currentStage(record: any): DunningStage {
  const value = text(record?.cobranca_recuperacao_etapa, 20) as DunningStage;
  return value in STAGE_ORDER ? value : "nenhuma";
}

export function dunningStageFor(record: any, now = new Date()): DunningStage {
  if (text(record?.status, 40) !== "inadimplente") return "nenhuma";
  const started = Date.parse(text(record?.inadimplencia_desde, 80));
  if (!Number.isFinite(started)) return "d0";
  const elapsedHours = Math.max(0, (now.getTime() - started) / 3600000);
  if (elapsedHours >= 168) return "d7";
  if (elapsedHours >= 120) return "d5";
  if (elapsedHours >= 72) return "d3";
  return "d0";
}

export function shouldAdvanceDunning(record: any, target: DunningStage) {
  return STAGE_ORDER[target] > STAGE_ORDER[currentStage(record)];
}

export function canReactivateWorkspaceAfterPayment(company: any) {
  const status = text(company?.status, 40);
  const reason = text(company?.suspensao_motivo, 80);
  if (status !== "suspensa") return true;
  return !reason || reason === "inadimplencia_saas";
}

export function recoveryPatch(record: any, timestamp: string) {
  const hadDelinquency = text(record?.status, 40) === "inadimplente"
    || Boolean(text(record?.inadimplencia_desde, 80))
    || currentStage(record) !== "nenhuma";
  return {
    hadDelinquency,
    patch: {
      cobranca_recuperacao_etapa: "nenhuma",
      inadimplencia_desde: "",
      ultima_falha_pagamento_em: "",
      cobranca_ultimo_aviso_em: "",
      cobranca_suspensa_em: "",
      stripe_hosted_invoice_url: "",
      stripe_invoice_pdf_url: "",
      cobranca_recuperada_em: hadDelinquency ? timestamp : text(record?.cobranca_recuperada_em, 80),
    },
  };
}

function stageCopy(stage: DunningStage, companyName: string, amount: string) {
  const suffix = amount ? ` no valor de ${amount}` : "";
  if (stage === "d0") return {
    subject: "Pagamento do Next OS não confirmado",
    title: "Pagamento não confirmado",
    message: `Não conseguimos confirmar a mensalidade do Next OS${suffix}. Seu acesso continua ativo durante o período de regularização.`,
  };
  if (stage === "d3") return {
    subject: "Pagamento do Next OS ainda está pendente",
    title: "Pagamento ainda pendente",
    message: `A mensalidade do Next OS${suffix} continua pendente. Regularize o pagamento para evitar a suspensão do workspace.`,
  };
  if (stage === "d5") return {
    subject: "Aviso de suspensão do Next OS",
    title: "Suspensão prevista em 2 dias",
    message: `O pagamento do Next OS${suffix} continua pendente. Se não houver regularização, o workspace ${companyName || "da sua empresa"} será suspenso ao completar 7 dias de inadimplência.`,
  };
  return {
    subject: "Acesso ao Next OS suspenso por pagamento pendente",
    title: "Workspace suspenso",
    message: `O workspace ${companyName || "da sua empresa"} foi suspenso após 7 dias com a mensalidade do Next OS${suffix} pendente. Assim que o Stripe confirmar o pagamento, a reativação será automática.`,
  };
}

async function adminProfile(entities: any, record: any) {
  const empresaId = text(record?.empresa_id, 160);
  const email = normalizeEmail(record?.admin_email);
  if (!empresaId || !email) return null;
  const rows = await entities.UsuarioAcesso.filter({
    empresa_id: empresaId,
    email_normalizado: email,
  }, "-updated_date", 20).catch(() => []);
  return (Array.isArray(rows) ? rows : []).find((item: any) =>
    item?.arquivado !== true
    && item?.status !== "revogado"
    && text(item?.papel, 40) === "admin"
  ) || null;
}

function providerMessageId(payload: Record<string, any>) {
  return waText(
    payload?.messageid
      || payload?.messageId
      || payload?.id
      || payload?.data?.messageid
      || payload?.data?.messageId
      || payload?.data?.id,
    240,
  );
}

export async function sendBillingWhatsApp(payload: Record<string, any>) {
  const entities = payload.entities;
  const empresaId = text(payload.empresaId, 160);
  const recipientId = text(payload.recipientId, 160);
  const phone = normalizeWhatsAppPhone(payload.phone);
  const key = text(payload.notificationKey, 700);
  const envGet = payload.envGet || Deno.env.get;
  const fetchImpl = payload.fetchImpl || fetch;
  const now = payload.now instanceof Date ? payload.now : new Date();

  if (!entities || !empresaId || !recipientId || !phone || !key) {
    return { sent: 0, skipped: 1, unavailable: true };
  }

  const existing = await entities.WhatsAppNotificationDelivery.filter({
    empresa_id: empresaId,
    audience: "internal",
    recipient_id: recipientId,
    status: "sent",
  }, "-sent_at", 200).catch(() => []);
  if ((Array.isArray(existing) ? existing : []).some((row: any) => text(row?.notification_key, 700) === key)) {
    return { sent: 0, skipped: 1, unavailable: false, duplicate: true };
  }

  const connection = await activeWhatsAppConnection(entities, empresaId).catch(() => null);
  if (!connection || connection?.status !== "connected" || connection?.notificacoes_habilitadas === false) {
    return { sent: 0, skipped: 1, unavailable: true };
  }
  if (phone === normalizeWhatsAppPhone(connection?.numero_conectado)) {
    return { sent: 0, skipped: 1, unavailable: false, selfRecipient: true };
  }

  const token = await decryptConnectionToken(connection, envGet).catch(() => "");
  const baseUrl = text(connection?.server_url, 1000).replace(/\/+$/, "");
  if (!token || !baseUrl) return { sent: 0, skipped: 1, unavailable: true };

  const lines = [
    "💰 *Next OS · cobrança*",
    "",
    `*${text(payload.title, 220)}*`,
    `• ${text(payload.message, 900)}`,
  ];
  const link = validHttps(payload.url);
  if (link) {
    lines.push("", `🔗 *${text(payload.linkLabel || "Regularizar pagamento", 120)}*`, link);
  }
  const message = lines.join("\n");

  try {
    const provider = await uazapiJson(fetchImpl, `${baseUrl}/send/text`, {
      method: "POST",
      token,
      body: JSON.stringify({
        number: phone,
        text: message,
        delay: Math.min(1800, Math.max(700, Math.round(message.length * 1.4))),
      }),
    });
    await entities.WhatsAppNotificationDelivery.create({
      empresa_id: empresaId,
      audience: "internal",
      recipient_id: recipientId,
      recipient_phone_last4: phone.slice(-4),
      notification_key: key,
      status: "sent",
      sent_at: now.toISOString(),
      provider_message_id: providerMessageId(provider),
      error_code: "",
    }).catch(() => undefined);
    return { sent: 1, skipped: 0, unavailable: false };
  } catch (error) {
    await entities.WhatsAppNotificationDelivery.create({
      empresa_id: empresaId,
      audience: "internal",
      recipient_id: recipientId,
      recipient_phone_last4: phone.slice(-4),
      notification_key: key,
      status: "failed",
      sent_at: now.toISOString(),
      provider_message_id: "",
      error_code: text((error as any)?.code || (error as any)?.message || "SEND_FAILED", 300),
    }).catch(() => undefined);
    return { sent: 0, skipped: 1, unavailable: false };
  }
}

async function audit(entities: any, record: any, action: string, now: Date, details: Record<string, unknown> = {}) {
  const empresaId = text(record?.empresa_id, 160);
  if (!empresaId) return;
  await entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: "AssinaturaSaaS",
    registro_id: text(record?.id, 160),
    acao: action,
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify(details),
    usuario_id: "automacao:saas_billing_dunning",
    origem: "funcao_backend",
    comando: action,
    correlation_id: `saas-billing:${text(record?.id, 120)}:${text(details.stage, 20) || now.toISOString()}`,
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: now.toISOString(),
  }).catch(() => undefined);
}

export async function processSubscriptionDunning(
  base44: any,
  entities: any,
  record: any,
  dependencies: BillingDunningDependencies = {},
) {
  if (!record?.id || record?.arquivado === true || text(record?.status, 40) !== "inadimplente") {
    return { processed: false, reason: "not_delinquent" };
  }
  const empresaId = text(record?.empresa_id, 160);
  if (!empresaId) return { processed: false, reason: "workspace_missing" };

  const now = dependencies.now || new Date();
  const target = dunningStageFor(record, now);
  if (!shouldAdvanceDunning(record, target)) {
    return { processed: false, reason: "stage_already_processed", stage: currentStage(record) };
  }

  const company = await entities.Empresa.get(empresaId).catch(() => null);
  if (!company || company?.arquivado === true || company?.is_plataforma === true) {
    return { processed: false, reason: "workspace_unavailable" };
  }

  const admin = await adminProfile(entities, record);
  const companyName = text(company?.nome || company?.nome_fantasia || record?.empresa_nome, 180);
  const amount = formatMoney(record?.valor_mensal_centavos);
  const copy = stageCopy(target, companyName, amount);
  const paymentUrl = validHttps(record?.stripe_hosted_invoice_url);
  const fallbackOrigin = text(
    (dependencies.envGet || Deno.env.get)("NEXTOS_PUBLIC_ORIGIN")
      || (dependencies.envGet || Deno.env.get)("NEXTOS_PUBLIC_BASE_URL")
      || "https://nextflowss.com",
    1000,
  ).replace(/\/+$/, "");
  const email = normalizeEmail(record?.admin_email);
  const adminName = text(record?.admin_nome || admin?.nome || "administrador", 160);

  let emailSent = false;
  if (email) {
    const paymentHtml = paymentUrl
      ? `<p><a href="${escapeHtml(paymentUrl)}" style="display:inline-block;padding:12px 18px;background:#e6007e;color:#fff;text-decoration:none;border-radius:10px;font-weight:700">Regularizar pagamento</a></p>`
      : `<p>Acesse <a href="${escapeHtml(fallbackOrigin)}/os/config/assinatura">Minha assinatura</a> para revisar a cobrança.</p>`;
    const body = [
      `<p>Olá, ${escapeHtml(adminName)}.</p>`,
      `<p>${escapeHtml(copy.message)}</p>`,
      paymentHtml,
      target === "d7"
        ? "<p>Após a confirmação do Stripe, o Next OS reativa o workspace automaticamente.</p>"
        : "<p>O Stripe pode realizar novas tentativas automaticamente enquanto a cobrança estiver pendente.</p>",
    ].join("");
    try {
      const sendEmail = dependencies.sendEmail
        || ((payload: any) => base44.asServiceRole.integrations.Core.SendEmail(payload));
      await sendEmail({ to: email, subject: copy.subject, body, from_name: "Next OS" });
      emailSent = true;
    } catch {
      emailSent = false;
    }
  }

  let whatsappSent = 0;
  let whatsappSelfRecipient = false;
  const phone = text(admin?.whatsapp_numero_autorizado, 120);
  if (admin?.whatsapp_notificacoes_habilitadas === true && phone) {
    try {
      const sendWhatsApp = dependencies.sendWhatsApp || sendBillingWhatsApp;
      const result: any = await sendWhatsApp({
        entities,
        empresaId,
        recipientId: text(admin?.id, 120) || email,
        phone,
        notificationKey: `saas-billing:${text(record.id, 120)}:${text(record.inadimplencia_desde, 80)}:${target}`,
        title: copy.title,
        message: copy.message,
        url: paymentUrl || (target === "d7" ? "" : `${fallbackOrigin}/os/config/assinatura`),
        linkLabel: paymentUrl ? "Regularizar pagamento" : "Abrir Minha assinatura",
        envGet: dependencies.envGet,
        fetchImpl: dependencies.fetchImpl,
        now,
      });
      whatsappSent = Number(result?.sent || 0);
      whatsappSelfRecipient = result?.selfRecipient === true;
    } catch {
      whatsappSent = 0;
    }
  }

  const mustSuspend = target === "d7";
  const notificationDelivered = emailSent || whatsappSent > 0;
  if (!notificationDelivered && !mustSuspend) {
    await audit(entities, record, "saas_billing_notice_delivery_failed", now, { stage: target });
    return { processed: false, reason: "delivery_failed", stage: currentStage(record), target, emailSent, whatsappSent, whatsappSelfRecipient };
  }

  if (mustSuspend && company?.status !== "suspensa") {
    await entities.Empresa.update(empresaId, { status: "suspensa", suspensao_motivo: "inadimplencia_saas" });
  }

  const patch: Record<string, unknown> = {
    cobranca_recuperacao_etapa: target,
    cobranca_ultimo_aviso_em: now.toISOString(),
    atualizado_em: now.toISOString(),
  };
  if (mustSuspend) patch.cobranca_suspensa_em = text(record?.cobranca_suspensa_em, 80) || now.toISOString();
  await entities.AssinaturaSaaS.update(String(record.id), patch);
  await audit(entities, record, mustSuspend ? "saas_billing_workspace_suspended" : "saas_billing_notice_sent", now, {
    stage: target,
    emailSent,
    whatsappSent,
    whatsappSelfRecipient,
    paymentUrlAvailable: Boolean(paymentUrl),
  });

  return {
    processed: true,
    stage: target,
    suspended: mustSuspend,
    emailSent,
    whatsappSent,
    whatsappSelfRecipient,
  };
}
