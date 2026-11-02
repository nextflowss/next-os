import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { PLAN_MAX_MODULES, PLAN_USER_LIMITS } from "../../shared/nextos-access.ts";
import { canReactivateWorkspaceAfterPayment, processSubscriptionDunning, recoveryPatch } from "../../shared/saas-billing-dunning.ts";

class StripeWebhookError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function text(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function normalizeEmail(value: unknown) {
  return text(value, 254).toLowerCase();
}

function slugify(value: unknown) {
  return text(value, 120)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(secret: string, payload: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return hex(new Uint8Array(signature));
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

async function verifyStripeSignature(rawBody: string, header: string) {
  const secret = text(Deno.env.get("STRIPE_WEBHOOK_SECRET"), 500);
  if (!secret) throw new StripeWebhookError(503, "Webhook do Stripe não configurado.", "STRIPE_WEBHOOK_NOT_CONFIGURED");
  const parts = header.split(",").map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2) || "";
  const signatures = parts.filter((part) => part.startsWith("v1=")).map((part) => part.slice(3));
  if (!timestamp || signatures.length === 0) throw new StripeWebhookError(400, "Assinatura Stripe inválida.", "INVALID_STRIPE_SIGNATURE");
  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) {
    throw new StripeWebhookError(400, "Assinatura Stripe expirada.", "EXPIRED_STRIPE_SIGNATURE");
  }
  const expected = await hmacHex(secret, `${timestamp}.${rawBody}`);
  if (!signatures.some((signature) => constantTimeEqual(signature, expected))) {
    throw new StripeWebhookError(400, "Assinatura Stripe inválida.", "INVALID_STRIPE_SIGNATURE");
  }
}

async function stripeGet(path: string) {
  const secret = text(Deno.env.get("STRIPE_SECRET_KEY"), 500);
  if (!secret) throw new StripeWebhookError(503, "Stripe não configurado.", "STRIPE_NOT_CONFIGURED");
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new StripeWebhookError(502, "Não foi possível consultar a assinatura no Stripe.", "STRIPE_LOOKUP_FAILED");
  return payload as any;
}

function subscriptionIdFromInvoice(invoice: any) {
  if (typeof invoice?.subscription === "string") return invoice.subscription;
  if (typeof invoice?.parent?.subscription_details?.subscription === "string") return invoice.parent.subscription_details.subscription;
  if (typeof invoice?.parent?.subscription_details?.subscription_id === "string") return invoice.parent.subscription_details.subscription_id;
  return "";
}

async function uniqueSlug(entities: any, requested: string) {
  const base = slugify(requested) || `empresa-${Date.now()}`;
  for (let index = 0; index < 100; index += 1) {
    const candidate = index === 0 ? base : `${base}-${index + 1}`;
    const rows = await entities.Empresa.filter({ slug: candidate }, "-created_date", 2);
    if (!Array.isArray(rows) || rows.length === 0) return candidate;
  }
  throw new StripeWebhookError(409, "Não foi possível gerar o workspace.", "COMPANY_SLUG_CONFLICT");
}

async function subscriptionRecord(entities: any, input: { recordId?: string; subscriptionId?: string; sessionId?: string }) {
  if (input.recordId) {
    const direct = await entities.AssinaturaSaaS.get(input.recordId).catch(() => null);
    if (direct) return direct;
  }
  if (input.subscriptionId) {
    const rows = await entities.AssinaturaSaaS.filter({ stripe_subscription_id: input.subscriptionId }, "-created_date", 5).catch(() => []);
    if (Array.isArray(rows) && rows[0]) return rows[0];
  }
  if (input.sessionId) {
    const rows = await entities.AssinaturaSaaS.filter({ stripe_checkout_session_id: input.sessionId }, "-created_date", 5).catch(() => []);
    if (Array.isArray(rows) && rows[0]) return rows[0];
  }
  return null;
}

async function nativeUserByEmail(entities: any, email: string) {
  const users = await entities.User.list("-created_date", 500).catch(() => []);
  return (Array.isArray(users) ? users : []).find((item: any) => normalizeEmail(item?.email) === email) || null;
}

async function provisionWorkspace(base44: any, record: any, stripe: { customerId?: string; subscriptionId?: string; invoiceId?: string }) {
  const entities = base44.asServiceRole.entities;
  const plan = ["start", "business", "pro", "pro_max"].includes(String(record?.plano || "")) ? String(record.plano) : "";
  if (!plan) throw new StripeWebhookError(409, "Plano da assinatura inválido.", "INVALID_SUBSCRIPTION_PLAN");
  const adminEmail = normalizeEmail(record?.admin_email);
  const adminNome = text(record?.admin_nome || adminEmail, 160);
  const empresaNome = text(record?.empresa_nome, 180);
  if (!adminEmail || !empresaNome) throw new StripeWebhookError(409, "Cadastro da assinatura incompleto.", "SUBSCRIPTION_DATA_INCOMPLETE");

  let company = record?.empresa_id ? await entities.Empresa.get(String(record.empresa_id)).catch(() => null) : null;
  if (!company) {
    const slug = await uniqueSlug(entities, empresaNome);
    const companyCreatedAt = new Date().toISOString();
    company = await entities.Empresa.create({
      nome: empresaNome,
      nome_fantasia: empresaNome,
      slug,
      status: "suspensa",
      plano: plan,
      limite_usuarios: PLAN_USER_LIMITS[plan] || PLAN_USER_LIMITS.business,
      email: adminEmail,
      is_plataforma: false,
      criado_em: companyCreatedAt,
      onboarding_status: "pendente",
      onboarding_iniciado_em: companyCreatedAt,
      arquivado: false,
    });
    await entities.AssinaturaSaaS.update(String(record.id), {
      empresa_id: String(company.id),
      status: "incompleta",
      atualizado_em: new Date().toISOString(),
    });
  }

  const allEmailProfiles = await entities.UsuarioAcesso.filter({ email_normalizado: adminEmail }, "-created_date", 50).catch(() => []);
  const conflicting = (Array.isArray(allEmailProfiles) ? allEmailProfiles : []).find((item: any) =>
    item?.arquivado !== true && item?.status !== "revogado" && String(item?.empresa_id || "") !== String(company.id)
  );
  if (conflicting) throw new StripeWebhookError(409, "O e-mail do administrador já pertence a outro workspace.", "ADMIN_EMAIL_CONFLICT");

  let profile = (Array.isArray(allEmailProfiles) ? allEmailProfiles : []).find((item: any) => String(item?.empresa_id || "") === String(company.id) && item?.arquivado !== true) || null;
  let native = await nativeUserByEmail(entities, adminEmail);
  const timestamp = new Date().toISOString();
  if (!profile) {
    profile = await entities.UsuarioAcesso.create({
      empresa_id: String(company.id),
      user_id: native ? String(native.id || "") : "",
      email_normalizado: adminEmail,
      nome: adminNome,
      status: native ? "ativo" : "convidado",
      papel: "admin",
      modulos_habilitados: [...(PLAN_MAX_MODULES[plan] || [])],
      categorias_responsabilidade: [],
      criado_por: "stripe",
      criado_em: timestamp,
      ativado_em: native ? timestamp : "",
      suspenso_em: "",
      revogado_em: "",
      ultimo_acesso_em: "",
      observacoes: "Administrador criado após ativação da assinatura no Stripe.",
      arquivado: false,
    });
  } else if (native && (!profile.user_id || profile.status === "convidado")) {
    profile = await entities.UsuarioAcesso.update(String(profile.id), {
      user_id: String(native.id || ""),
      status: "ativo",
      ativado_em: profile.ativado_em || timestamp,
      suspenso_em: "",
      revogado_em: "",
      arquivado: false,
    });
  }

  if (!native && profile?.status === "convidado" && !profile?.convite_nativo_enviado_em) {
    try {
      await base44.users.inviteUser(adminEmail, "user");
      profile = await entities.UsuarioAcesso.update(String(profile.id), { convite_nativo_enviado_em: timestamp });
    } catch (inviteError) {
      const upstreamStatus = Number((inviteError as any)?.response?.status ?? (inviteError as any)?.status);
      if (upstreamStatus !== 409) {
        await entities.AssinaturaSaaS.update(String(record.id), {
          status: "incompleta",
          erro_provisionamento: "A assinatura foi ativada, mas o convite de acesso ainda não pôde ser enviado.",
          atualizado_em: new Date().toISOString(),
        }).catch(() => undefined);
        throw new StripeWebhookError(502, "A assinatura foi ativada, mas o convite de acesso não pôde ser enviado.", "NATIVE_INVITE_FAILED");
      }
    }
  }

  const recoveryTimestamp = new Date().toISOString();
  const recovery = recoveryPatch(record, recoveryTimestamp);
  const canReactivateWorkspace = canReactivateWorkspaceAfterPayment(company);
  await entities.Empresa.update(String(company.id), {
    ...(canReactivateWorkspace ? { status: "ativa", suspensao_motivo: "" } : {}),
    plano: plan,
    limite_usuarios: PLAN_USER_LIMITS[plan] || PLAN_USER_LIMITS.business,
  });
  const updated = await entities.AssinaturaSaaS.update(String(record.id), {
    empresa_id: String(company.id),
    status: "ativa",
    stripe_customer_id: text(stripe.customerId || record?.stripe_customer_id, 200),
    stripe_subscription_id: text(stripe.subscriptionId || record?.stripe_subscription_id, 200),
    stripe_invoice_id: text(stripe.invoiceId || record?.stripe_invoice_id, 200),
    provisionado_em: record?.provisionado_em || new Date().toISOString(),
    erro_provisionamento: "",
    ...recovery.patch,
    atualizado_em: recoveryTimestamp,
  });

  if (recovery.hadDelinquency) {
    await entities.EventoSistema.create({
      empresa_id: String(company.id),
      entidade: "AssinaturaSaaS",
      registro_id: String(record.id),
      acao: "saas_billing_recovered",
      dados_anteriores: JSON.stringify({ status: record?.status || "", cobranca_recuperacao_etapa: record?.cobranca_recuperacao_etapa || "" }),
      dados_posteriores: JSON.stringify({ status: "ativa", recuperada_em: recoveryTimestamp }),
      usuario_id: "stripe",
      origem: "funcao_backend",
      comando: "saas_billing_recovered",
      correlation_id: `stripe-recovery:${text(stripe.invoiceId || stripe.subscriptionId || record.id, 180)}`,
      status_processamento: "nao_aplicavel",
      processado_pelo_agente: false,
      erro_processamento: "",
      data_evento: recoveryTimestamp,
    }).catch(() => undefined);
  }

  const publicBase = text(Deno.env.get("NEXTOS_PUBLIC_BASE_URL"), 500).replace(/\/$/, "");
  if (publicBase && record?.stripe_checkout_session_id) {
    try {
      await base44.asServiceRole.integrations.Core.SendEmail({
        to: adminEmail,
        subject: "Seu acesso ao Next OS está liberado",
        body: `<p>Olá, ${adminNome}.</p><p>Sua assinatura do Next OS foi ativada e o workspace <strong>${empresaNome}</strong> foi criado.</p><p><a href="${publicBase}/next-os/ativar?session_id=${encodeURIComponent(String(record.stripe_checkout_session_id))}">Criar sua senha e acessar o Next OS</a></p>`,
        from_name: "Next OS",
      });
    } catch {
      // O e-mail é auxiliar. O checkout já redireciona para a tela de ativação.
    }
  }
  return updated;
}

async function updateSubscriptionStatus(entities: any, record: any, status: string, eventType: string, eventAt: string) {
  if (!record?.id) return;
  await entities.AssinaturaSaaS.update(String(record.id), {
    status,
    ultimo_evento_stripe: eventType,
    ultimo_evento_em: eventAt,
    atualizado_em: eventAt,
  });
}

export async function handleRequest(req: Request) {
  const base44 = createClientFromRequest(req);
  const entities = base44.asServiceRole.entities;
  let eventLog: any = null;
  try {
    const rawBody = await req.text();
    const signature = text(req.headers.get("stripe-signature"), 3000);
    await verifyStripeSignature(rawBody, signature);
    const event = JSON.parse(rawBody);
    const eventId = text(event?.id, 200);
    const eventType = text(event?.type, 160);
    if (!eventId || !eventType) throw new StripeWebhookError(400, "Evento Stripe inválido.", "INVALID_STRIPE_EVENT");

    const previous = await entities.PagamentoStripeEvento.filter({ stripe_event_id: eventId }, "-created_date", 5).catch(() => []);
    const existing = Array.isArray(previous) ? previous[0] : null;
    if (existing?.processado === true) return Response.json({ received: true, duplicate: true });
    eventLog = existing || await entities.PagamentoStripeEvento.create({
      stripe_event_id: eventId,
      tipo: eventType,
      processado: false,
      criado_em: new Date().toISOString(),
    });

    const object = event?.data?.object || {};
    const eventAt = new Date(Number(event?.created || Math.floor(Date.now() / 1000)) * 1000).toISOString();

    if (eventType === "checkout.session.completed") {
      const record = await subscriptionRecord(entities, {
        recordId: text(object?.metadata?.assinatura_saas_id, 200) || text(object?.client_reference_id, 200),
        sessionId: text(object?.id, 200),
      });
      if (record) {
        await entities.AssinaturaSaaS.update(String(record.id), {
          stripe_checkout_session_id: text(object?.id, 200),
          stripe_customer_id: typeof object?.customer === "string" ? object.customer : record?.stripe_customer_id || "",
          stripe_subscription_id: typeof object?.subscription === "string" ? object.subscription : record?.stripe_subscription_id || "",
          ultimo_evento_stripe: eventType,
          ultimo_evento_em: eventAt,
          atualizado_em: eventAt,
        });
      }
    } else if (eventType === "invoice.paid") {
      const subscriptionId = subscriptionIdFromInvoice(object);
      const subscription = subscriptionId ? await stripeGet(`subscriptions/${encodeURIComponent(subscriptionId)}`) : null;
      const record = await subscriptionRecord(entities, {
        recordId: text(subscription?.metadata?.assinatura_saas_id, 200),
        subscriptionId,
      });
      if (record && subscription && ["active", "trialing"].includes(String(subscription.status || ""))) {
        await provisionWorkspace(base44, record, {
          customerId: typeof subscription.customer === "string" ? subscription.customer : "",
          subscriptionId,
          invoiceId: text(object?.id, 200),
        });
      }
    } else if (eventType === "invoice.payment_failed") {
      const subscriptionId = subscriptionIdFromInvoice(object);
      const record = await subscriptionRecord(entities, { subscriptionId });
      if (record) {
        const incidentStartedAt = text(record?.inadimplencia_desde, 80) || eventAt;
        const patch = {
          status: "inadimplente",
          stripe_invoice_id: text(object?.id, 200) || record?.stripe_invoice_id || "",
          stripe_hosted_invoice_url: text(object?.hosted_invoice_url, 1800) || record?.stripe_hosted_invoice_url || "",
          stripe_invoice_pdf_url: text(object?.invoice_pdf, 1800) || record?.stripe_invoice_pdf_url || "",
          inadimplencia_desde: incidentStartedAt,
          ultima_falha_pagamento_em: eventAt,
          cobranca_recuperacao_etapa: text(record?.cobranca_recuperacao_etapa, 20) || "nenhuma",
          ultimo_evento_stripe: eventType,
          ultimo_evento_em: eventAt,
          atualizado_em: eventAt,
        };
        const updatedRecord = await entities.AssinaturaSaaS.update(String(record.id), patch);
        await processSubscriptionDunning(base44, entities, { ...record, ...patch, ...(updatedRecord || {}) }, {
          now: new Date(eventAt),
        }).catch(() => undefined);
      }
    } else if (["customer.subscription.created", "customer.subscription.updated"].includes(eventType)) {
      const subscriptionId = text(object?.id, 200);
      const record = await subscriptionRecord(entities, {
        recordId: text(object?.metadata?.assinatura_saas_id, 200),
        subscriptionId,
      });
      if (record) {
        const stripeStatus = String(object?.status || "");
        const mapped = ["active", "trialing"].includes(stripeStatus)
          ? (record?.provisionado_em ? "ativa" : "incompleta")
          : ["past_due", "unpaid"].includes(stripeStatus)
            ? "inadimplente"
            : ["canceled", "incomplete_expired"].includes(stripeStatus)
              ? "cancelada"
              : "incompleta";
        const statusPatch: Record<string, unknown> = {
          stripe_customer_id: typeof object?.customer === "string" ? object.customer : record?.stripe_customer_id || "",
          stripe_subscription_id: subscriptionId,
          status: mapped,
          current_period_end: object?.current_period_end ? new Date(Number(object.current_period_end) * 1000).toISOString() : record?.current_period_end || "",
          cancel_at_period_end: object?.cancel_at_period_end === true,
          ultimo_evento_stripe: eventType,
          ultimo_evento_em: eventAt,
          atualizado_em: eventAt,
        };
        if (mapped === "inadimplente") {
          statusPatch.inadimplencia_desde = text(record?.inadimplencia_desde, 80) || eventAt;
          statusPatch.ultima_falha_pagamento_em = text(record?.ultima_falha_pagamento_em, 80) || eventAt;
          statusPatch.cobranca_recuperacao_etapa = text(record?.cobranca_recuperacao_etapa, 20) || "nenhuma";
        }
        const updatedRecord = await entities.AssinaturaSaaS.update(String(record.id), statusPatch);
        if (stripeStatus === "trialing" && !record?.provisionado_em) {
          await provisionWorkspace(base44, { ...record, ...statusPatch, ...(updatedRecord || {}) }, {
            customerId: typeof object?.customer === "string" ? object.customer : record?.stripe_customer_id || "",
            subscriptionId,
            invoiceId: record?.stripe_invoice_id || "",
          });
        } else if (["canceled", "incomplete_expired"].includes(stripeStatus) && record?.empresa_id) {
          await entities.Empresa.update(String(record.empresa_id), { status: "suspensa", suspensao_motivo: "assinatura_encerrada" }).catch(() => undefined);
        } else if (["active", "trialing"].includes(stripeStatus) && record?.provisionado_em && (record?.status === "inadimplente" || record?.inadimplencia_desde)) {
          await provisionWorkspace(base44, { ...record, ...statusPatch, ...(updatedRecord || {}) }, {
            customerId: typeof object?.customer === "string" ? object.customer : record?.stripe_customer_id || "",
            subscriptionId,
            invoiceId: record?.stripe_invoice_id || "",
          }).catch(() => undefined);
        }
      }
    } else if (eventType === "customer.subscription.deleted") {
      const subscriptionId = text(object?.id, 200);
      const record = await subscriptionRecord(entities, {
        recordId: text(object?.metadata?.assinatura_saas_id, 200),
        subscriptionId,
      });
      if (record) {
        await updateSubscriptionStatus(entities, record, "cancelada", eventType, eventAt);
        if (record?.empresa_id) await entities.Empresa.update(String(record.empresa_id), { status: "suspensa", suspensao_motivo: "assinatura_encerrada" }).catch(() => undefined);
      }
    }

    await entities.PagamentoStripeEvento.update(String(eventLog.id), {
      processado: true,
      processado_em: new Date().toISOString(),
      erro: "",
    });
    return Response.json({ received: true });
  } catch (caught) {
    if (eventLog?.id) {
      await entities.PagamentoStripeEvento.update(String(eventLog.id), {
        processado: false,
        erro: text(caught instanceof Error ? caught.message : caught, 1000),
      }).catch(() => undefined);
    }
    const error = caught instanceof StripeWebhookError
      ? caught
      : new StripeWebhookError(500, "Falha ao processar evento do Stripe.", "STRIPE_WEBHOOK_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
