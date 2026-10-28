import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { handleRequest as handleNextosAI } from "../../shared/function-handlers/nextosAI.ts";
import { handleRequest as handleMCP } from "../../shared/function-handlers/nextosMCPRead.ts";
import { handleRequest as handleAuthorizedData } from "../../shared/function-handlers/nextosAuthorizedData.ts";
import {
  activeWhatsAppConnection,
  decryptConnectionToken,
  legacyUazapiInstanceToken,
  normalizeWhatsAppPhone,
  uazapiBaseUrl,
  uazapiJson,
  waText,
} from "../../shared/whatsapp-uazapi.ts";

type AgentDependencies = {
  createClient?: typeof createClientFromRequest;
  fetchImpl?: typeof fetch;
  envGet?: (name: string) => string | undefined;
  now?: () => Date;
  runAI?: typeof handleNextosAI;
  runMCP?: typeof handleMCP;
  runAuthorized?: typeof handleAuthorizedData;
  decryptToken?: typeof decryptConnectionToken;
};

class WhatsAppAgentError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function parseJson(value: unknown) {
  if (!value || typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function fakeUser(profile: any) {
  return {
    id: waText(profile?.user_id || profile?.id, 180),
    email: waText(profile?.email_normalizado, 320),
    role: String(profile?.papel || "") === "admin" ? "admin" : "user",
    full_name: waText(profile?.nome, 180),
  };
}

function delegatedClient(profile: any, entities: any) {
  const user = fakeUser(profile);
  return {
    auth: { me: async () => user },
    asServiceRole: { entities },
    cleanup: () => undefined,
  };
}

function internalRequest(payload: Record<string, unknown>) {
  return new Request("https://nextos.internal/whatsapp-agent", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function responseData(response: Response) {
  const data = await response.json().catch(() => ({})) as Record<string, any>;
  return { ok: response.ok, status: response.status, data };
}

async function invokeMCP(
  payload: Record<string, unknown>,
  profile: any,
  entities: any,
  deps: AgentDependencies,
  now: Date,
) {
  const fakeClient = delegatedClient(profile, entities);
  const authorized = deps.runAuthorized || handleAuthorizedData;
  const delegate = (request: Request) => authorized(request, {
    createClient: () => fakeClient,
    now: () => now,
  });
  const runner = deps.runMCP || handleMCP;
  return responseData(await runner(internalRequest(payload), { delegate, now: () => now }));
}

function fortalezaDate(now: Date, offsetDays = 0) {
  const shifted = new Date(now.getTime() + offsetDays * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(shifted);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function normalizeIntent(value: unknown) {
  return String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim();
}

function readIntent(message: string, now: Date) {
  const text = normalizeIntent(message);
  const mutationIntent = /\b(crie|criar|agende|agendar|reagende|reagendar|mude|mudar|altere|alterar|atualize|atualizar|cancele|cancelar|arquive|arquivar|marque|remarque)\b/.test(text);
  if (!mutationIntent && (/\bagenda\b|compromiss|reunioes|reuniao|gravacoes|gravacao/.test(text))) {
    const date = /amanha/.test(text) ? fortalezaDate(now, 1) : /hoje/.test(text) ? fortalezaDate(now) : fortalezaDate(now);
    return { operation: "list_agenda", date, limit: 30 };
  }
  if (/tarefa/.test(text) && /atrasad|vencid/.test(text)) return { operation: "list_overdue_tasks", limit: 30 };
  if (/entregavel/.test(text) && /pendent|atrasad/.test(text)) return { operation: "list_pending_deliverables", overdue_only: /atrasad/.test(text), limit: 30 };
  if (/\bfinanceir|contas? a receber|inadimpl|quanto.*receber|valores? em aberto/.test(text)) return { operation: "financial_summary" };
  if (/\bclientes?\b/.test(text) && /listar|lista|quais|mostrar|mostre|tenho/.test(text)) return { operation: "list_clients", limit: 30 };
  if (/\bciclos?\b/.test(text) && /listar|lista|quais|mostrar|mostre|ativos/.test(text)) return { operation: "list_cycles", limit: 30 };
  if (/resumo.*empresa|resumo.*operacao|como.*operacao|visao geral/.test(text)) return { operation: "company_summary" };
  return null;
}

function brDate(value: unknown) {
  const date = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

function money(value: unknown) {
  const amount = Number(value || 0);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(amount)
    : "R$ 0,00";
}

function formatMCPRead(operation: string, data: Record<string, any>) {
  if (operation === "list_agenda") {
    const rows = Array.isArray(data.agenda) ? data.agenda : [];
    if (!rows.length) return `Nenhum compromisso encontrado para ${brDate(data.date)}.`;
    return [
      `Agenda de ${brDate(data.date)}:`,
      ...rows.slice(0, 20).map((item: any) => {
        const time = waText(item?.hora_inicio, 20) || "--:--";
        const end = waText(item?.hora_fim, 20);
        const place = waText(item?.local, 160);
        return `• ${time}${end ? `–${end}` : ""} · ${waText(item?.titulo, 180)}${place ? ` · ${place}` : ""}`;
      }),
    ].join("\n");
  }
  if (operation === "list_overdue_tasks") {
    const rows = Array.isArray(data.overdue_tasks) ? data.overdue_tasks : [];
    if (!rows.length) return "Você não tem tarefas atrasadas visíveis no seu perfil.";
    return ["Tarefas atrasadas:", ...rows.slice(0, 20).map((item: any) => `• ${waText(item?.titulo, 180)} · prazo ${brDate(item?.prazo)}`)].join("\n");
  }
  if (operation === "list_pending_deliverables") {
    const rows = Array.isArray(data.pending_deliverables) ? data.pending_deliverables : [];
    if (!rows.length) return "Não encontrei entregáveis pendentes nesse filtro.";
    return ["Entregáveis pendentes:", ...rows.slice(0, 20).map((item: any) => `• ${waText(item?.nome_peca || item?.tema_titulo, 180)} · ${waText(item?.status_da_peca, 80) || "pendente"}`)].join("\n");
  }
  if (operation === "financial_summary") {
    return [
      "Resumo financeiro:",
      `• Em aberto: ${money(data.open_total)} (${Number(data.open_count || 0)} lançamento(s))`,
      `• Em atraso: ${money(data.overdue_total)} (${Number(data.overdue_count || 0)} lançamento(s))`,
    ].join("\n");
  }
  if (operation === "list_clients") {
    const rows = Array.isArray(data.clients) ? data.clients : [];
    if (!rows.length) return "Não encontrei clientes visíveis no seu perfil.";
    return ["Clientes:", ...rows.slice(0, 20).map((item: any) => `• ${waText(item?.nome, 180)} · ${waText(item?.status, 80)}`)].join("\n");
  }
  if (operation === "list_cycles") {
    const rows = Array.isArray(data.cycles) ? data.cycles : [];
    if (!rows.length) return "Não encontrei ciclos visíveis no seu perfil.";
    return ["Ciclos:", ...rows.slice(0, 20).map((item: any) => `• ${waText(item?.nome_ciclo, 180)} · ${waText(item?.status_do_ciclo, 80)}`)].join("\n");
  }
  if (operation === "company_summary") {
    return [
      "Resumo da operação:",
      `• Clientes ativos: ${Number(data?.clients?.active || 0)}`,
      `• Ciclos ativos: ${Number(data?.cycles?.active || 0)}`,
      `• Tarefas em aberto: ${Number(data?.tasks?.open || 0)} · atrasadas: ${Number(data?.tasks?.overdue || 0)}`,
      `• Entregáveis pendentes: ${Number(data?.deliverables?.pending || 0)}`,
    ].join("\n");
  }
  return "Consulta concluída.";
}

function normalizeAction(input: any) {
  const operationRaw = normalizeIntent(input?.operation);
  const operation = ["criar", "create", "adicionar"].includes(operationRaw) ? "create"
    : ["atualizar", "editar", "alterar", "update"].includes(operationRaw) ? "update"
    : ["arquivar", "archive", "delete", "excluir"].includes(operationRaw) ? "archive"
    : operationRaw;
  let data: Record<string, unknown> = {};
  try {
    const parsed = typeof input?.data_json === "string" ? JSON.parse(input.data_json || "{}") : input?.data;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
  } catch {
    data = {};
  }
  return {
    operation,
    entity: waText(input?.entity, 80),
    id: waText(input?.id, 160),
    data,
    confirmMessage: waText(input?.confirm_message || input?.confirmMessage, 500),
  };
}

function isConfirmation(value: string) {
  return ["confirmar", "confirmo", "confirmar comando", "sim confirmar", "sim, confirmar"].includes(normalizeIntent(value));
}

function isCancellation(value: string) {
  return ["cancelar", "cancela", "cancelar comando", "nao confirmar"].includes(normalizeIntent(value));
}

async function pendingCommand(entities: any, empresaId: string, profileId: string, chatPhone: string, now: Date) {
  const rows = await entities.WhatsAppPendingCommand.filter({
    empresa_id: empresaId,
    usuario_acesso_id: profileId,
    chat_phone: chatPhone,
    status: "pending_confirmation",
  }, "-created_at", 20).catch(() => []);
  const list = Array.isArray(rows) ? rows : [];
  for (const item of list) {
    const expires = Date.parse(String(item?.expires_at || ""));
    if (Number.isFinite(expires) && expires > now.getTime()) return item;
    if (item?.id) await entities.WhatsAppPendingCommand.update(item.id, { status: "expired" }).catch(() => undefined);
  }
  return null;
}

async function executeConfirmedActions(
  pending: any,
  profile: any,
  entities: any,
  deps: AgentDependencies,
  now: Date,
) {
  let actions: any[] = [];
  try {
    const parsed = JSON.parse(String(pending?.actions_json || "[]"));
    actions = Array.isArray(parsed) ? parsed : [];
  } catch {
    actions = [];
  }
  if (!actions.length) throw new WhatsAppAgentError(409, "A confirmação não possui ações válidas.", "WHATSAPP_PENDING_ACTIONS_INVALID");

  const results: string[] = [];
  for (let index = 0; index < actions.length; index += 1) {
    const action = normalizeAction(actions[index]);
    if (!["create", "update", "archive"].includes(action.operation) || !action.entity) {
      results.push("• Uma ação inválida foi ignorada.");
      continue;
    }
    const commandId = `whatsapp-${waText(pending.command_id, 80)}-${index}`.slice(0, 120);
    let mode = action.operation === "archive" ? "sensitive" : "operational";
    const payload: Record<string, unknown> = {
      mode,
      resource: action.entity,
      action: action.operation,
      id: action.id,
      data: action.data,
      command_id: commandId,
      reason: "Comando confirmado pelo usuário via WhatsApp.",
      ...(mode === "sensitive" ? { confirmed: true } : {}),
    };
    let outcome = await invokeMCP(payload, profile, entities, deps, now);
    const retrySensitive = !outcome.ok
      && ["MCP_CONFIRMATION_REQUIRED", "MCP_RESOURCE_NOT_ALLOWED", "MCP_ACTION_NOT_ALLOWED"].includes(String(outcome.data?.code || ""));
    if (retrySensitive) {
      mode = "sensitive";
      outcome = await invokeMCP({ ...payload, mode, confirmed: true }, profile, entities, deps, now);
    }
    if (outcome.ok) {
      const replay = outcome.data?.idempotentReplay === true ? " (já estava processada)" : "";
      results.push(`• ✅ ${action.entity} ${action.operation === "create" ? "criado" : action.operation === "archive" ? "arquivado" : "atualizado"}${replay}.`);
    } else {
      results.push(`• ❌ ${action.entity}: ${waText(outcome.data?.error, 300) || "não foi possível executar"}.`);
    }
  }
  return results.join("\n");
}

async function runCentralAgent(
  message: string,
  sourceEvent: any,
  profile: any,
  entities: any,
  deps: AgentDependencies,
  now: Date,
) {
  const runner = deps.runAI || handleNextosAI;
  const fakeClient = delegatedClient(profile, entities);
  const reference = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Fortaleza",
    dateStyle: "full",
    timeStyle: "short",
  }).format(now);
  const jobId = `whatsapp:${waText(sourceEvent?.correlation_id || sourceEvent?.id, 90)}`.slice(0, 110);
  const response = await runner(internalRequest({
    operation: "central_operacional",
    empresaId: waText(profile?.empresa_id, 120),
    jobId,
    messages: [{
      role: "user",
      content: `Data e hora de referência (America/Fortaleza): ${reference}.\nSolicitação recebida pelo WhatsApp: ${message}`,
    }],
  }), {
    createClient: () => fakeClient,
    fetch: deps.fetchImpl || fetch,
    envGet: deps.envGet || Deno.env.get,
  });
  return responseData(response);
}

async function sendReply(
  entities: any,
  empresaId: string,
  connectionId: string,
  chatPhone: string,
  message: string,
  deps: AgentDependencies,
) {
  const envGet = deps.envGet || Deno.env.get;
  const fetchImpl = deps.fetchImpl || fetch;
  let connection = connectionId ? await entities.WhatsAppConnection.get(connectionId).catch(() => null) : null;
  if (!connection) connection = await activeWhatsAppConnection(entities, empresaId);
  let baseUrl = "";
  let token = "";
  if (connection?.id) {
    baseUrl = waText(connection.server_url, 1000).replace(/\/+$/, "");
    token = await (deps.decryptToken || decryptConnectionToken)(connection, envGet);
  } else {
    baseUrl = uazapiBaseUrl(envGet);
    token = legacyUazapiInstanceToken(envGet);
  }
  if (!baseUrl || !token) throw new WhatsAppAgentError(503, "A conexão do WhatsApp não está disponível.", "WHATSAPP_REPLY_CONNECTION_UNAVAILABLE");
  await uazapiJson(fetchImpl, `${baseUrl}/send/text`, {
    method: "POST",
    token,
    body: JSON.stringify({ number: chatPhone, text: waText(message, 4000) }),
  });
}

async function processOne(
  entities: any,
  sourceEvent: any,
  deps: AgentDependencies,
  now: Date,
) {
  const snapshot = parseJson(sourceEvent?.dados_posteriores);
  const empresaId = waText(sourceEvent?.empresa_id, 120);
  const profileId = waText(snapshot?.authorized_profile_id, 120);
  const chatPhone = normalizeWhatsAppPhone(snapshot?.chat_phone);
  const message = waText(snapshot?.message_text || snapshot?.text_preview, 8000);
  const connectionId = waText(snapshot?.connection_id, 120);
  if (!empresaId || !profileId || !chatPhone || !message) {
    await entities.EventoSistema.update(sourceEvent.id, {
      status_processamento: "ignorado",
      processado_pelo_agente: false,
      erro_processamento: "Mensagem sem contexto suficiente para o agente.",
    });
    return { id: sourceEvent.id, status: "ignored" };
  }

  const profile = await entities.UsuarioAcesso.get(profileId).catch(() => null);
  if (!profile || profile.arquivado === true || profile.status !== "ativo"
    || profile.whatsapp_agente_habilitado !== true
    || String(profile.empresa_id || "") !== empresaId
    || normalizeWhatsAppPhone(profile.whatsapp_numero_autorizado) !== normalizeWhatsAppPhone(snapshot?.sender_last4 && snapshot?.self_chat ? snapshot?.chat_phone : snapshot?.chat_phone)) {
    await entities.EventoSistema.update(sourceEvent.id, {
      status_processamento: "ignorado",
      processado_pelo_agente: false,
      erro_processamento: "Autorização do WhatsApp não está mais ativa.",
    });
    return { id: sourceEvent.id, status: "ignored" };
  }

  // Valida plano MCP antes de interpretar ou executar qualquer solicitação.
  const health = await invokeMCP({ operation: "health" }, profile, entities, deps, now);
  if (!health.ok) {
    await sendReply(entities, empresaId, connectionId, chatPhone, waText(health.data?.error, 1000) || "Seu perfil não possui acesso ao MCP do Next OS.", deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: "denied" };
  }

  const pending = await pendingCommand(entities, empresaId, profileId, chatPhone, now);
  if (pending && isConfirmation(message)) {
    await entities.WhatsAppPendingCommand.update(pending.id, { status: "executing" });
    try {
      const resultMessage = await executeConfirmedActions(pending, profile, entities, deps, now);
      await entities.WhatsAppPendingCommand.update(pending.id, { status: "executed", executed_at: now.toISOString(), last_error: "" });
      await sendReply(entities, empresaId, connectionId || waText(pending.connection_id, 120), chatPhone, `Comando confirmado.\n${resultMessage}`, deps);
      await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
      return { id: sourceEvent.id, status: "confirmed" };
    } catch (error) {
      const messageSafe = waText((error as Error)?.message, 500) || "Falha ao executar a confirmação.";
      await entities.WhatsAppPendingCommand.update(pending.id, { status: "error", last_error: messageSafe });
      throw error;
    }
  }
  if (pending && isCancellation(message)) {
    await entities.WhatsAppPendingCommand.update(pending.id, { status: "cancelled" });
    await sendReply(entities, empresaId, connectionId || waText(pending.connection_id, 120), chatPhone, "Comando cancelado. Nenhuma alteração foi executada.", deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: "cancelled" };
  }
  if (pending) {
    await entities.WhatsAppPendingCommand.update(pending.id, { status: "cancelled" }).catch(() => undefined);
  }

  const directRead = readIntent(message, now);
  if (directRead) {
    const result = await invokeMCP(directRead, profile, entities, deps, now);
    const reply = result.ok ? formatMCPRead(String(directRead.operation), result.data) : (waText(result.data?.error, 1000) || "Não foi possível concluir a consulta.");
    await sendReply(entities, empresaId, connectionId, chatPhone, reply, deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: result.ok ? "read" : "read_error" };
  }

  const agent = await runCentralAgent(message, sourceEvent, profile, entities, deps, now);
  if (!agent.ok) {
    const fallback = waText(agent.data?.error, 1200) || "Não consegui interpretar esse comando agora.";
    await sendReply(entities, empresaId, connectionId, chatPhone, fallback, deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: "ai_denied" };
  }

  const content = waText(agent.data?.content, 3000);
  const rawActions = Array.isArray(agent.data?.actions) ? agent.data.actions : [];
  const actions = rawActions.map(normalizeAction).filter((action) => ["create", "update", "archive"].includes(action.operation) && action.entity);
  if (actions.length) {
    const commandId = waText(sourceEvent?.correlation_id || sourceEvent?.id || crypto.randomUUID(), 100);
    const confirmMessage = rawActions.map((action: any) => waText(action?.confirm_message, 500)).filter(Boolean).join("\n")
      || `Confirma executar ${actions.length} alteração(ões) no Next OS?`;
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    await entities.WhatsAppPendingCommand.create({
      empresa_id: empresaId,
      usuario_acesso_id: profileId,
      user_id: waText(profile.user_id, 180),
      connection_id: connectionId,
      chat_phone: chatPhone,
      source_event_id: waText(sourceEvent.id, 120),
      command_id: commandId,
      actions_json: JSON.stringify(actions),
      prompt: message,
      confirm_message: confirmMessage,
      status: "pending_confirmation",
      created_at: now.toISOString(),
      expires_at: expiresAt,
      executed_at: "",
      last_error: "",
    });
    const reply = [content, confirmMessage, "", "Para executar, responda exatamente: CONFIRMAR", "Para desistir: CANCELAR"].filter(Boolean).join("\n");
    await sendReply(entities, empresaId, connectionId, chatPhone, reply, deps);
  } else {
    await sendReply(entities, empresaId, connectionId, chatPhone, content || "Consulta concluída.", deps);
  }

  await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
  return { id: sourceEvent.id, status: actions.length ? "awaiting_confirmation" : "answered" };
}

export async function handleRequest(request: Request, deps: AgentDependencies = {}) {
  const base44 = (deps.createClient || createClientFromRequest)(request);
  try {
    const user = await base44.auth.me();
    if (!user || String(user.role || "").toLowerCase() !== "admin") {
      return Response.json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
    }
    const body = await request.json().catch(() => ({})) as Record<string, any>;
    if (!["scheduled_whatsapp_agent", "event_whatsapp_agent", "manual_whatsapp_agent"].includes(waText(body?.mode, 80))) {
      return Response.json({ error: "Invalid processing mode.", code: "INVALID_MODE" }, { status: 400 });
    }
    const entities = base44.asServiceRole.entities;
    const now = deps.now?.() || new Date();
    const pending = await entities.EventoSistema.filter({
      entidade: "WhatsAppWebhook",
      status_processamento: "pendente",
    }, "data_evento", 30).catch(() => []);

    const results: any[] = [];
    for (const item of Array.isArray(pending) ? pending : []) {
      const current = await entities.EventoSistema.get(item.id).catch(() => item);
      if (!current || current.status_processamento !== "pendente") continue;
      await entities.EventoSistema.update(current.id, { status_processamento: "processando", erro_processamento: "" });
      try {
        results.push(await processOne(entities, { ...current, status_processamento: "processando" }, deps, now));
      } catch (error) {
        const message = waText((error as Error)?.message, 700) || "Falha no agente WhatsApp.";
        await entities.EventoSistema.update(current.id, {
          status_processamento: "erro",
          processado_pelo_agente: false,
          erro_processamento: message,
        }).catch(() => undefined);
        results.push({ id: current.id, status: "error" });
      }
    }
    return Response.json({ ok: true, processed: results.length, results });
  } catch (caught) {
    const error = caught instanceof WhatsAppAgentError
      ? caught
      : new WhatsAppAgentError(500, "Não foi possível processar o agente do WhatsApp.", "WHATSAPP_AGENT_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
