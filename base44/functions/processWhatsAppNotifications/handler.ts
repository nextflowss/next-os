import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canAccessModule, normalizeRole, planHasCapability } from "../../shared/nextos-access.ts";
import { normalizeAgencyHours } from "../../shared/agency-hours.ts";
import { buildWeeklyScriptPlan } from "../../shared/weekly-script-milestones.ts";
import {
  ensureClientPortalAccess,
  nextOSPublicOrigin,
  sendNotificationBatch,
  type MirrorNotificationItem,
} from "../../shared/whatsapp-notification-delivery.ts";

export type ProcessWhatsAppNotificationsDependencies = {
  createClient?: (request: Request) => any;
  envGet?: (name: string) => string | undefined;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

const defaultDependencies: ProcessWhatsAppNotificationsDependencies = {
  createClient: createClientFromRequest,
};

function safeText(value: unknown, max = 1000) {
  return String(value ?? "").trim().slice(0, max);
}

function parseJson(value: unknown) {
  try { return JSON.parse(String(value || "{}")); } catch { return {}; }
}

function hasOwn(value: any, key: string) {
  return Boolean(value && Object.prototype.hasOwnProperty.call(value, key));
}

function formatDateShort(value: unknown) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(safeText(value, 20));
  return match ? `${match[3]}/${match[2]}` : safeText(value, 20);
}

function formatMoneyBRL(value: unknown) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return "";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(amount).replace(/[\u00a0\u202f]/g, " ");
}

function clientFinanceDescription(finance: any) {
  const raw = safeText(finance?.descricao || finance?.registro_financeiro || "Cobrança", 260);
  const description = raw.includes("|") ? safeText(raw.split("|").slice(1).join("|"), 220) : raw;
  const openAmount = Number(finance?.saldo_aberto);
  const totalAmount = Number(finance?.total_previsto);
  const amount = Number.isFinite(openAmount) && openAmount > 0
    ? openAmount
    : (Number.isFinite(totalAmount) && totalAmount > 0 ? totalAmount : 0);
  return {
    description: description || "Cobrança",
    amount: formatMoneyBRL(amount),
  };
}

function eventDedupKey(row: any, entity: string, id: string, command: string) {
  const timestamp = Date.parse(safeText(row?.data_evento || row?.created_date, 100));
  const bucket = Number.isFinite(timestamp) ? Math.floor(timestamp / 300000) : safeText(row?.id || row?.correlation_id, 120);
  const action = command || safeText(row?.acao, 120) || "evento";
  return `event:${entity || "evento"}:${id || "sem-registro"}:${action}:${bucket}`;
}

function localDateTime(date: string, time = "23:59") {
  const parsed = new Date(`${date}T${time || "23:59"}:00-03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function encode(value: unknown) {
  return encodeURIComponent(safeText(value, 300));
}

function pieceRoute(piece: any, cycleId = "") {
  const id = safeText(piece?.id, 160);
  const cycle = safeText(cycleId || piece?.ciclo_mensal_id, 160);
  if (cycle && id) return `/os/pecas?ciclo=${encode(cycle)}&peca=${encode(id)}&abrir=grupo`;
  if (cycle) return `/os/pecas?ciclo=${encode(cycle)}&abrir=grupo`;
  return "/os/pecas";
}

function eventModule(entity: string, command: string) {
  if (entity === "RoteiroControle") return "tarefas";
  if (entity === "RoteiroGeracao" || command.includes("script")) return "roteiros_ia";
  if (entity === "PecaConteudo" || command.includes("deliverable") || command === "UploadArquivoNoDrive" || command.startsWith("social_publication")) return "pecas";
  if (entity === "Cliente") return "clientes";
  if (entity === "Contrato" || entity === "ContratoAceiteEletronico" || command.includes("contract")) return "contratos";
  if (entity === "Financeiro") return "financeiro";
  if (entity === "Tarefa" || entity === "Agenda") return "tarefas";
  if (entity === "Projeto") return "projetos";
  return "";
}

export function canReceiveInternalItem(profile: any, role: string, item: any) {
  if (profile?.whatsapp_supervisor_geral === true) return true;
  // Admin sem supervisão é perfil técnico: não recebe alertas operacionais.
  if (role === "admin") return false;
  const profileId = safeText(profile?.id, 160);
  const userId = safeText(profile?.user_id, 160);
  const owners = (Array.isArray(item?.ownerIds) ? item.ownerIds : [])
    .map((value: unknown) => safeText(value, 160))
    .filter(Boolean);
  if (owners.length) return owners.includes(profileId) || owners.includes(userId);
  const fallbackRole = safeText(item?.fallbackRole, 40);
  if (fallbackRole) return role === fallbackRole;
  return false;
}

function responsibleIds(item: any) {
  return [...new Set([
    ...(Array.isArray(item?.responsaveis_ids) ? item.responsaveis_ids : []),
    item?.responsavel_id,
  ].map((value) => safeText(value, 160)).filter(Boolean))];
}

function operationalContext(lookups: any, record: any, includeClient = true, separator = " · ") {
  if (!record) return "";
  const cycleId = safeText(record?.ciclo_mensal_id || (record?.nome_ciclo ? record?.id : ""), 160);
  const projectId = safeText(record?.projeto_id || (record?.nome_projeto ? record?.id : ""), 160);
  const cycle = cycleId ? lookups?.cycles?.get?.(cycleId) : null;
  const project = projectId ? lookups?.projects?.get?.(projectId) : null;
  const clientId = safeText(record?.cliente_id || cycle?.cliente_id || project?.cliente_id, 160);
  const client = clientId ? lookups?.clients?.get?.(clientId) : null;
  const clientName = safeText(client?.nome_fantasia || client?.nome || client?.razao_social, 180);
  const projectName = safeText(project?.nome_projeto || record?.nome_projeto, 180);
  return [
    includeClient && clientName ? `Cliente: ${clientName}` : "",
    projectName ? `Projeto: ${projectName}` : "",
  ].filter(Boolean).join(separator);
}

function recordingClientLine(lookups: any, record: any, label = "Cliente") {
  if (!record) return "";
  const cycleId = safeText(record?.ciclo_mensal_id, 160);
  const cycle = cycleId ? lookups?.cycles?.get?.(cycleId) : null;
  const clientId = safeText(record?.cliente_id || cycle?.cliente_id, 160);
  const client = clientId ? lookups?.clients?.get?.(clientId) : null;
  const clientName = safeText(client?.nome_fantasia || client?.nome || client?.razao_social, 180);
  return clientName ? `${label}: ${clientName}` : "";
}

// Lembretes de trabalho nunca usam o periodo comercial do ciclo como prazo.
function internalTaskContext(lookups: any, record: any) {
  const client = recordingClientLine(lookups, record);
  if (client) return client;
  const project = lookups?.projects?.get?.(safeText(record?.projeto_id, 160));
  const projectName = safeText(project?.nome_projeto || record?.nome_projeto, 180);
  return projectName ? `Projeto: ${projectName}` : "";
}

function taskDigestSummary(lookups: any, record: any, due: string, state: "late" | "today" | "upcoming" | "review", daysLate = 0) {
  const context = internalTaskContext(lookups, record);
  return {
    category: "task",
    client: context.replace(/^(Cliente|Projeto):\s*/i, ""),
    task: safeText(record?.titulo || "Tarefa", 230),
    due,
    state,
    daysLate,
  };
}

export function approvalReminderStage(knownAt: string, now: Date) {
  const known = Date.parse(safeText(knownAt, 100));
  const daysWaiting = Number.isFinite(known) ? Math.max(0, Math.floor((now.getTime() - known) / 86400000)) : 0;
  let stageDay = 0;
  if (daysWaiting >= 7) stageDay = 7 + Math.floor((daysWaiting - 7) / 7) * 7;
  else if (daysWaiting >= 3) stageDay = 3;
  else if (daysWaiting >= 1) stageDay = 1;
  return {
    key: stageDay === 0 ? "initial" : `day${stageDay}`,
    daysWaiting,
    detail: daysWaiting > 0 ? `aguardando há ${daysWaiting} ${daysWaiting === 1 ? "dia" : "dias"}` : "aguardando aprovação",
  };
}

function sameIds(left: any, right: any) {
  const a = responsibleIds(left).sort();
  const b = responsibleIds(right).sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function nextTaskOwners(tasks: any[], cycleId: string, types: string[]) {
  const wanted = new Set(types);
  const next = tasks
    .filter((task) => safeText(task?.ciclo_mensal_id, 160) === cycleId)
    .filter((task) => task?.arquivado !== true && !["concluida", "cancelada"].includes(String(task?.status || "")))
    .filter((task) => wanted.has(String(task?.tipo || "")))
    .sort((a, b) => Number(a?.ordem || 9999) - Number(b?.ordem || 9999))[0];
  return responsibleIds(next);
}

// Prioriza a tarefa de publicacao da peca; nos ciclos legados usa a tarefa geral.
// Mesmo que a tarefa tenha sido concluida cedo demais, o video aprovado ainda
// precisa de acompanhamento ate a publicacao ser registrada.
export function publicationTaskForPiece(piece: any, tasks: any[]) {
  const id = safeText(piece?.id, 160);
  const cycleId = safeText(piece?.ciclo_mensal_id, 160);
  if (!id || !cycleId || !Array.isArray(tasks)) return null;
  const matches = tasks.filter((task: any) => {
    if (task?.arquivado === true || task?.status === "cancelada" || task?.tipo !== "publicacao") return false;
    const taskPieceId = safeText(task?.peca_conteudo_id, 160);
    const taskCycleId = safeText(task?.ciclo_mensal_id, 160);
    const taskCompanyId = safeText(task?.empresa_id, 160);
    const pieceCompanyId = safeText(piece?.empresa_id, 160);
    if (taskCompanyId && pieceCompanyId && taskCompanyId !== pieceCompanyId) return false;
    if (taskCycleId && taskCycleId !== cycleId) return false;
    return taskPieceId === id || (!taskPieceId && taskCycleId === cycleId);
  });
  return matches.sort((a: any, b: any) => {
    const rank = (task: any) => (
      (safeText(task?.peca_conteudo_id, 160) === id ? 10 : 0)
      + (!["concluida", "cancelada"].includes(String(task?.status || "")) && task?.concluida !== true ? 1 : 0)
    );
    return rank(b) - rank(a) || Number(a?.ordem || 9999) - Number(b?.ordem || 9999);
  })[0] || null;
}

function publicationOwnersForPiece(piece: any, lookups: any) {
  const taskOwners = responsibleIds(publicationTaskForPiece(piece, lookups?.taskList || []));
  if (taskOwners.length) return taskOwners;
  const cycleOwners = responsibleIds(lookups?.cycles?.get?.(safeText(piece?.ciclo_mensal_id, 160)));
  return cycleOwners.length ? cycleOwners : responsibleIds(piece);
}

export function isApprovedVideoPendingPublication(piece: any) {
  return Boolean(piece && piece.arquivado !== true && isVideoDeliverable(piece)
    && pieceWorkflowStatus(piece.status_da_peca) === "aprovado"
    && piece.publicado !== true && !safeText(piece.data_publicacao_real, 40));
}

function whatsappPreferenceForItem(item: any) {
  const type = safeText(item?.type, 120);
  if (type.startsWith("tarefa") || type === "publicacao_pendente") return "tarefas";
  if (type.startsWith("agenda")) return "agenda";
  if (type.startsWith("projeto")) return "projetos";
  if (type.includes("aprovacao") || type.includes("roteiro") || type === "entregavel_ajuste" || type === "entregavel_aprovado") return "aprovacoes";
  if (type.includes("entregavel") || type.includes("publicacao")) return "entregaveis";
  if (type.includes("finance")) return "financeiro";
  if (type.includes("lead") || type.includes("comercial")) return "comercial";
  if (type.includes("contrato")) return "contratos";
  if (type.includes("ciclo")) return "ciclos";
  return "";
}

function profileWantsWhatsAppItem(profile: any, item: any) {
  if (profile?.whatsapp_notificacoes_habilitadas !== true) return false;
  if (profile?.whatsapp_supervisor_geral === true) return true;
  const preference = whatsappPreferenceForItem(item);
  if (!preference) return true;
  const selected = Array.isArray(profile?.whatsapp_notificacoes_tipos)
    ? profile.whatsapp_notificacoes_tipos.map((value: unknown) => safeText(value, 80)).filter(Boolean)
    : [];
  return selected.includes(preference);
}

function agendaNotification(item: any, now: Date, data: any): any {
  if (!item || item.arquivado === true || item.status === "cancelado" || item.status === "realizado") return null;
  const date = safeText(item.data, 20);
  const time = safeText(item.hora_inicio, 10);
  const isRecording = safeText(item.tipo, 80) === "gravacao";
  const context = isRecording
    ? recordingClientLine(data?.lookups, item, "Cliente")
    : operationalContext(data?.lookups, item);
  if (!date) return null;

  if (safeText(item.tipo, 80) === "gravacao" && time) {
    const reminder = portalRecordingReminderStage(date, time, safeText(item.updated_date || item.created_date, 100), now, "internal");
    if (!reminder) return null;
    return {
      key: `agenda:${safeText(item.id, 160)}:${date}:${time}:${reminder.key}`,
      type: "agenda_gravacao",
      title: reminder.title,
      message: [
        context,
        `Data: ${formatDateShort(date)} às ${time}`,
      ].filter(Boolean).join("\n"),
      createdAt: now.toISOString(),
      route: `/os/tarefas?view=agenda&agenda=${encode(item.id)}`,
      priority: reminder.priority,
      requiredModule: "tarefas",
      ownerIds: [item.responsavel_id],
    };
  }

  const target = localDateTime(date, time || "23:59");
  if (!target) return null;
  const diff = target.getTime() - now.getTime();
  if (diff < -2 * 60 * 60 * 1000 || diff > 48 * 60 * 60 * 1000) return null;
  const hours = Math.max(0, Math.round(diff / 3600000));
  const isSoon = diff <= 2 * 60 * 60 * 1000;
  const label = item.tipo === "publicacao" ? "Publicação" : item.tipo === "reuniao" ? "Reunião" : item.tipo === "visita" ? "Visita" : "Compromisso";
  return {
    key: `agenda:${safeText(item.id, 160)}:${date}:${time}`,
    type: "agenda",
    title: isSoon ? `${label} em breve` : `${label} agendada`,
    message: `${safeText(item.titulo || label, 240)}${context ? ` · ${context}` : ""} · ${date}${time ? ` às ${time}` : ""}${hours && !isSoon ? ` · em cerca de ${hours}h` : ""}`,
    createdAt: now.toISOString(),
    route: `/os/tarefas?view=agenda&agenda=${encode(item.id)}`,
    priority: isSoon ? "alta" : "normal",
    requiredModule: "tarefas",
    ownerIds: [item.responsavel_id],
  };
}

export function portalRecordingReminderStage(
  date: string,
  time: string,
  knownAt: string,
  now: Date,
  audience: "internal" | "portal" = "internal",
) {
  const target = localDateTime(date, time);
  const known = new Date(knownAt);
  if (!target || Number.isNaN(known.getTime())) return null;
  const diff = target.getTime() - now.getTime();
  if (diff <= 0) return null;

  // Não duplica lembrete quando a gravação acabou de ser criada/reagendada.
  const lead = target.getTime() - known.getTime();
  if (diff <= 2 * 60 * 60 * 1000 && lead >= 3 * 60 * 60 * 1000) {
    return { key: "two_hours", title: "Gravação em 2 horas", priority: "alta" as const };
  }
  if (audience === "internal" && diff <= 24 * 60 * 60 * 1000 && diff > 2 * 60 * 60 * 1000 && lead >= 30 * 60 * 60 * 1000) {
    return { key: "day_before", title: "Gravação amanhã", priority: "alta" as const };
  }
  return null;
}

function latestRecordingScheduleEvent(events: any[], agenda: any) {
  const agendaId = safeText(agenda?.id, 160);
  const candidates = (Array.isArray(events) ? events : [])
    .filter((event: any) => safeText(event?.entidade, 120) === "Agenda" && safeText(event?.registro_id, 160) === agendaId)
    .map((event: any) => {
      const before = parseJson(event?.dados_anteriores);
      const after = parseJson(event?.dados_posteriores);
      const current = { ...before, ...after, ...agenda };
      const created = String(event?.acao || "") === "create" || safeText(event?.comando, 160) === "nextos_create_Agenda";
      const rescheduled = !created
        && String(current?.status || "") !== "cancelado"
        && (safeText(before?.data, 20) !== safeText(after?.data || agenda?.data, 20)
          || safeText(before?.hora_inicio, 20) !== safeText(after?.hora_inicio || agenda?.hora_inicio, 20));
      if (!created && !rescheduled) return null;
      return {
        id: safeText(event?.id || event?.correlation_id || event?.registro_id, 240),
        at: safeText(event?.data_evento || event?.created_date, 100),
        kind: created ? "created" : "rescheduled",
      };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => String(b.at || "").localeCompare(String(a.at || "")));
  return candidates[0] || null;
}

function easterSundayUtc(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

function dateOffsetUtc(date: Date, days: number) {
  const shifted = new Date(date.getTime());
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted;
}

function isoDateUtc(date: Date) {
  return date.toISOString().slice(0, 10);
}

function brazilBillingNonBusinessDates(year: number) {
  const fixed = [
    `${year}-01-01`,
    `${year}-04-21`,
    `${year}-05-01`,
    `${year}-09-07`,
    `${year}-10-12`,
    `${year}-11-02`,
    `${year}-11-15`,
    `${year}-11-20`,
    `${year}-12-25`,
  ];
  const easter = easterSundayUtc(year);
  return new Set([
    ...fixed,
    isoDateUtc(dateOffsetUtc(easter, -48)),
    isoDateUtc(dateOffsetUtc(easter, -47)),
    isoDateUtc(dateOffsetUtc(easter, -2)),
    isoDateUtc(dateOffsetUtc(easter, 60)),
  ]);
}

export function isBillingBusinessWindow(now: Date, extraHolidays: string[] = []) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || "";
  const weekday = value("weekday");
  if (weekday === "Sat" || weekday === "Sun") return false;
  const year = Number(value("year"));
  const date = `${value("year")}-${value("month")}-${value("day")}`;
  if (Number.isFinite(year) && brazilBillingNonBusinessDates(year).has(date)) return false;
  const localHolidays = new Set((Array.isArray(extraHolidays) ? extraHolidays : [])
    .map((item) => safeText(item, 20).slice(0, 10))
    .filter(Boolean));
  if (localHolidays.has(date)) return false;
  const hour = Number(value("hour"));
  const minute = Number(value("minute"));
  const minutes = hour * 60 + minute;
  return minutes >= 8 * 60 && minutes < 18 * 60;
}

function fortalezaDate(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
}

// Horarios operacionais podem ser alterados por empresa; as regras fixas da
// cobranca permanecem exclusivamente em isBillingBusinessWindow.
function agencyCalendar(now: Date, extraHolidays: string[] = [], hours: unknown = null) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Fortaleza", year: "numeric", month: "2-digit",
    day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || "";
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const date = `${value("year")}-${value("month")}-${value("day")}`;
  const weekDay = weekdays[value("weekday")];
  const day = normalizeAgencyHours(hours).days[weekDay];
  const holiday = brazilBillingNonBusinessDates(Number(value("year"))).has(date)
    || extraHolidays.some((item) => safeText(item, 20).slice(0, 10) === date);
  const currentMinutes = Number(value("hour")) * 60 + Number(value("minute"));
  const [openingHour, openingMinute] = day.start.split(":").map(Number);
  const [closingHour, closingMinute] = day.end.split(":").map(Number);
  return {
    date, day, holiday,
    currentMinutes,
    openingMinutes: openingHour * 60 + openingMinute,
    closingMinutes: closingHour * 60 + closingMinute,
  };
}

export function isAgencyBusinessWindow(now: Date, extraHolidays: string[] = [], hours: unknown = null) {
  const calendar = agencyCalendar(now, extraHolidays, hours);
  return calendar.day.enabled && !calendar.holiday
    && calendar.currentMinutes >= calendar.openingMinutes
    && calendar.currentMinutes < calendar.closingMinutes;
}

export function internalNotificationEventSince(now: Date, extraHolidays: string[] = [], hours: unknown = null) {
  const today = fortalezaDate(now);
  let cursor = new Date(`${today}T12:00:00-03:00`);

  // Busca o fechamento do último dia útil. Assim eventos criados depois das 18h,
  // durante o fim de semana ou em feriado continuam disponíveis para o espelho
  // no próximo dia útil sem ampliar a janela para uma semana inteira de histórico.
  for (let day = 0; day < 10; day += 1) {
    cursor = new Date(cursor.getTime() - 86400000);
    const day = agencyCalendar(cursor, extraHolidays, hours);
    if (!day.day.enabled || day.holiday) continue;
    return new Date(`${day.date}T${day.day.end}:00-03:00`).toISOString();
  }

  return new Date(now.getTime() - 7 * 86400000).toISOString();
}

export function isTimeSensitiveInternalNotification(item: any) {
  const type = safeText(item?.type, 100).toLowerCase();
  const title = safeText(item?.title, 240).toLowerCase();
  if (type === "agenda_gravacao" && title.includes("em 2 horas")) return true;
  if (type === "agenda" && title.includes("em breve")) return true;
  return false;
}

export function canSendInternalNotificationNow(_item: any, now: Date, extraHolidays: string[] = [], hours: unknown = null) {
  // Os avisos operacionais respeitam o horario configurado por empresa.
  return isAgencyBusinessWindow(now, extraHolidays, hours);
}

export function portalFinanceReminderStage(due: string, now: Date, extraHolidays: string[] = []) {
  if (!isBillingBusinessWindow(now, extraHolidays)) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
  const dueAt = new Date(`${due}T12:00:00-03:00`);
  const todayAt = new Date(`${today}T12:00:00-03:00`);
  if (Number.isNaN(dueAt.getTime()) || Number.isNaN(todayAt.getTime())) return null;
  const daysFromDue = Math.round((todayAt.getTime() - dueAt.getTime()) / 86400000);

  // Cliente só entra na régua depois que a cobrança realmente venceu.
  if (daysFromDue <= 0) return null;

  // Régua: 1º, 5º, 10º, 20º e 30º dia de atraso.
  // Depois de 30 dias, um novo estágio a cada 15 dias.
  let stageDay = 1;
  if (daysFromDue >= 30) stageDay = 30 + Math.floor((daysFromDue - 30) / 15) * 15;
  else if (daysFromDue >= 20) stageDay = 20;
  else if (daysFromDue >= 10) stageDay = 10;
  else if (daysFromDue >= 5) stageDay = 5;

  return {
    key: `late${stageDay}`,
    title: stageDay === 1 ? "Cobrança em atraso" : "Lembrete de pagamento",
    detail: `${daysFromDue} ${daysFromDue === 1 ? "dia" : "dias"} em atraso`,
    priority: "alta" as const,
    daysLate: daysFromDue,
  };
}

export function internalFinanceReminderStage(due: string, now: Date) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
  const dueAt = new Date(`${due}T12:00:00-03:00`);
  const todayAt = new Date(`${today}T12:00:00-03:00`);
  if (Number.isNaN(dueAt.getTime()) || Number.isNaN(todayAt.getTime())) return null;
  const daysLate = Math.round((todayAt.getTime() - dueAt.getTime()) / 86400000);
  if (daysLate < 0) return null;
  if (daysLate === 0) return { key: "due0", title: "Cobrança vence hoje", daysLate: 0 };

  let stageDay = 1;
  if (daysLate >= 30) stageDay = 30 + Math.floor((daysLate - 30) / 15) * 15;
  else if (daysLate >= 15) stageDay = 15;
  else if (daysLate >= 7) stageDay = 7;
  else if (daysLate >= 3) stageDay = 3;

  return {
    key: `late${stageDay}`,
    title: stageDay === 1 ? "Cobrança em atraso" : "Cobrança continua em atraso",
    daysLate,
  };
}

function financeNotification(item: any, now: Date, data: any): any {
  if (!item || item.arquivado === true || item.natureza !== "conta_receber" || ["pago", "cancelado"].includes(String(item.status_pagamento || ""))) return null;
  const due = safeText(item.data_vencimento, 20);
  if (!due) return null;
  const reminder = internalFinanceReminderStage(due, now);
  if (!reminder) return null;
  const description = safeText(item.registro_financeiro || item.descricao || "Conta a receber", 220);
  const context = operationalContext(data?.lookups, item);
  const lateDetail = reminder.daysLate > 0 ? ` · ${reminder.daysLate} ${reminder.daysLate === 1 ? "dia" : "dias"} em atraso` : "";
  return {
    key: `finance:${safeText(item.id, 160)}:${due}:${reminder.key}`,
    type: "financeiro",
    title: reminder.title,
    message: `${description}${context ? ` · ${context}` : ""} · vencimento ${due}${lateDetail}`,
    createdAt: now.toISOString(),
    route: "/os/financeiro/receber",
    priority: "alta",
    requiredModule: "financeiro",
    ownerIds: [],
    fallbackRole: "financeiro",
  };
}

export function internalTaskReminderStage(due: string, now: Date) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
  const dueAt = new Date(`${due}T12:00:00-03:00`);
  const todayAt = new Date(`${today}T12:00:00-03:00`);
  if (Number.isNaN(dueAt.getTime()) || Number.isNaN(todayAt.getTime())) return null;
  const daysLate = Math.round((todayAt.getTime() - dueAt.getTime()) / 86400000);
  if (daysLate < 0) return null;
  if (daysLate === 0) return { key: "due0", title: "Tarefa vence hoje", daysLate: 0 };

  let stageDay = 1;
  if (daysLate >= 7) stageDay = 7 + Math.floor((daysLate - 7) / 7) * 7;
  else if (daysLate >= 3) stageDay = 3;

  return {
    key: `late${stageDay}`,
    title: stageDay === 1 ? "Tarefa atrasada" : "Tarefa continua atrasada",
    daysLate,
  };
}

export function internalInProgressTaskReminderStage(due: string, now: Date) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
  const dueAt = new Date(`${due}T12:00:00-03:00`);
  const todayAt = new Date(`${today}T12:00:00-03:00`);
  if (Number.isNaN(dueAt.getTime()) || Number.isNaN(todayAt.getTime())) return null;
  const daysLate = Math.round((todayAt.getTime() - dueAt.getTime()) / 86400000);
  // Tarefa já iniciada tem tolerância operacional. Só pedir revisão a partir do 3º dia.
  if (daysLate < 3) return null;
  const stageDay = daysLate >= 7 ? 7 + Math.floor((daysLate - 7) / 7) * 7 : 3;
  return { key: `review${stageDay}`, daysLate };
}

function hasFutureRecordingAgenda(item: any, now: Date, data: any) {
  if (safeText(item?.tipo, 80) !== "gravacao") return false;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
  const taskId = safeText(item?.id, 120);
  const cycleId = safeText(item?.ciclo_mensal_id, 120);
  return (Array.isArray(data?.agenda) ? data.agenda : []).some((event: any) => {
    if (!event || event.arquivado === true || event.status === "cancelado" || event.tipo !== "gravacao") return false;
    const eventDate = safeText(event.data, 20);
    if (!eventDate || eventDate < today) return false;
    const eventTaskId = safeText(event.tarefa_id, 120);
    if (eventTaskId) return eventTaskId === taskId;
    return Boolean(cycleId && safeText(event.ciclo_mensal_id, 120) === cycleId);
  });
}

// Digest diario: uma unica rodada por dia util, consolidada por destinatario.
// As datas aqui sao da tarefa ou da peca, nunca do ciclo mensal.
export function dailyTaskNotification(item: any, now: Date, data: any, extraHolidays: string[] = [], hours: unknown = null): any {
  if (!item || item.arquivado === true || item.concluida === true || ["concluida", "cancelada", "bloqueada"].includes(String(item.status || ""))) return null;
  const due = safeText(item.prazo, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const today = fortalezaDate(now);
  const nextBusiness = nextBusinessDate(today, extraHolidays, hours);
  if (due > nextBusiness) return null;
  if (safeText(item.tipo, 80) === "gravacao" && hasFutureRecordingAgenda(item, now, data)) return null;
  const daysLate = Math.max(0, Math.round((Date.parse(today + "T12:00:00-03:00") - Date.parse(due + "T12:00:00-03:00")) / 86400000));
  const state = due < today ? (item.status === "em_andamento" ? "review" : "late") : due === today ? "today" : "upcoming";
  const summary = taskDigestSummary(data?.lookups, item, due, state, daysLate);
  return {
    key: `task-daily:${safeText(item.id, 160)}:${today}:${due}`,
    type: "tarefa_resumo",
    title: "Resumo de tarefas",
    message: [summary.client ? `Cliente: ${summary.client}` : "", summary.task, `Prazo: ${formatDateShort(due)}`].filter(Boolean).join("\n"),
    summary,
    createdAt: now.toISOString(),
    route: `/os/tarefas?tarefa=${encode(item.id)}`,
    priority: state === "late" ? "alta" : "normal",
    requiredModule: "tarefas",
    ownerIds: responsibleIds(item),
  };
}

// Recuperacao de aprovacao + cobranca diaria por video. A fonte de verdade e a
// peca persistida: funciona mesmo quando a automacao por evento foi cancelada.
// A deduplicacao usa empresa/destinatario/chave no remetente existente.
export function publicationPendingNotification(piece: any, now: Date, data: any, extraHolidays: string[] = [], hours: unknown = null): any {
  if (!isApprovedVideoPendingPublication(piece)) return null;
  const due = safeText(piece.data_publicacao_prevista || piece.prazo, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const today = fortalezaDate(now);
  if (due > nextBusinessDate(today, extraHolidays, hours)) return null;
  const task = publicationTaskForPiece(piece, data?.tasks);
  const ownerIds = publicationOwnersForPiece(piece, data?.lookups);
  if (!ownerIds.length) return null;

  // A aprovacao do fim de expediente sera espelhada na abertura seguinte.
  // Evita mensagem duplicada de "aprovou" e "publicar" na mesma abertura.
  const recentEventSince = internalNotificationEventSince(now, extraHolidays, hours);
  const justApproved = (data?.events || []).some((event: any) =>
    safeText(event?.comando, 160) === "client_portal_approve_deliverable"
    && safeText(event?.registro_id, 160) === safeText(piece.id, 160)
    && safeText(event?.data_evento || event?.created_date, 100) >= recentEventSince);
  if (justApproved) return null;

  const daysLate = Math.max(0, Math.round((
    Date.parse(today + "T12:00:00-03:00") - Date.parse(due + "T12:00:00-03:00")
  ) / 86400000));
  const client = internalTaskContext(data?.lookups, piece);
  const name = [safeText(piece.nome_peca, 100), safeText(piece.tema_titulo, 150)].filter(Boolean).join(" — ");
  return {
    key: `publication-daily:piece:${safeText(piece.id, 160)}:${today}:${due}`,
    type: "publicacao_pendente",
    title: daysLate > 0 ? "Vídeo aprovado com publicação atrasada" : "Vídeo aprovado para publicação",
    message: [
      client,
      `Vídeo: ${name || "Vídeo aprovado"}`,
      `Prazo de publicação: ${formatDateShort(due)}`,
      daysLate > 0 ? `Atraso: ${daysLate} ${daysLate === 1 ? "dia" : "dias"}` : "",
      "Sua ação: publicar ou reagendar e registrar a atualização no Next OS.",
    ].filter(Boolean).join("\n"),
    createdAt: now.toISOString(),
    route: task?.id ? `/os/tarefas?tarefa=${encode(task.id)}` : pieceRoute(piece),
    priority: "alta",
    requiredModule: task?.id ? "tarefas" : "pecas",
    ownerIds,
  };
}

export function pieceEditingDigestNotification(piece: any, now: Date, data: any, extraHolidays: string[] = [], hours: unknown = null): any {
  if (!piece || piece.arquivado === true || ["publicado", "cancelado", "aprovado", "aguardando_aprovacao"].includes(String(piece.status_da_peca || ""))) return null;
  const due = safeText(piece.prazo_edicao, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !safeText(piece.link_brutos, 2000)) return null;
  const today = fortalezaDate(now);
  const nextBusiness = nextBusinessDate(today, extraHolidays, hours);
  if (due > nextBusiness) return null;
  const daysLate = Math.max(0, Math.round((Date.parse(today + "T12:00:00-03:00") - Date.parse(due + "T12:00:00-03:00")) / 86400000));
  const summary = taskDigestSummary(data?.lookups, { ...piece, titulo: `Editar ${safeText(piece.nome_peca || piece.tema_titulo, 200)}` }, due, due < today ? "late" : due === today ? "today" : "upcoming", daysLate);
  const cycleEditingTask = data?.tasks?.find((task: any) =>
    safeText(task.ciclo_mensal_id, 160) === safeText(piece.ciclo_mensal_id, 160)
    && task.tipo === "edicao" && task.arquivado !== true);
  return {
    key: `piece-edit-daily:${safeText(piece.id, 160)}:${today}:${due}`,
    type: "tarefa_resumo",
    title: "Resumo de tarefas",
    message: `${summary.client} · ${summary.task} · Prazo: ${formatDateShort(due)}`,
    summary,
    createdAt: now.toISOString(),
    route: pieceRoute(piece),
    priority: summary.state === "late" ? "alta" : "normal",
    requiredModule: "tarefas",
    ownerIds: responsibleIds(cycleEditingTask).length ? responsibleIds(cycleEditingTask) : responsibleIds(piece),
  };
}

function nextBusinessDate(today: string, extraHolidays: string[] = [], hours: unknown = null) {
  let next = new Date(today + "T12:00:00-03:00");
  for (let i = 0; i < 14; i += 1) {
    next = new Date(next.getTime() + 86400000);
    const day = agencyCalendar(next, extraHolidays, hours);
    if (day.day.enabled && !day.holiday) return day.date;
  }
  return today;
}

function isDailyDigestTime(now: Date, extraHolidays: string[], hours: unknown = null) {
  const calendar = agencyCalendar(now, extraHolidays, hours);
  return calendar.day.enabled && !calendar.holiday
    && calendar.currentMinutes >= calendar.openingMinutes + 5
    && calendar.currentMinutes < calendar.closingMinutes;
}

export function weeklyRoteiroReminder(item: any, cycleId: string, ownerIds: string[], now: Date, lookups: any, extraHolidays: string[] = [], hours: unknown = null) {
  if (!item || item.released || !ownerIds.length || !item.due) return null;
  const today = fortalezaDate(now);
  if (item.due > nextBusinessDate(today, extraHolidays, hours)) return null;
  const daysLate = Math.max(0, Math.round((Date.parse(today + "T12:00:00-03:00") - Date.parse(item.due + "T12:00:00-03:00")) / 86400000));
  const state = item.due < today ? "late" : item.due === today ? "today" : "upcoming";
  const cycle = lookups.cycles.get(cycleId);
  const label = item.generated
    ? `Aprovar/liberar roteiro do ${item.title}`
    : `Criar roteiro do ${item.title}`;
  const summary = taskDigestSummary(lookups, {
    titulo: label, ciclo_mensal_id: cycleId, cliente_id: cycle?.cliente_id,
  }, item.due, state, daysLate);
  return {
    key: `script-daily:${cycleId}:${item.index}:${today}:${item.due}`,
    type: "tarefa_resumo", title: "Resumo de roteiros",
    message: [summary.client ? `Cliente: ${summary.client}` : "", label,
      `Prazo: ${formatDateShort(item.due)}`].filter(Boolean).join("\n"),
    summary, createdAt: now.toISOString(),
    priority: state === "late" ? "alta" : "normal",
    requiredModule: "tarefas", ownerIds,
    route: `/os/tarefas?ciclo=${encode(cycleId)}`,
  };
}

export function taskNotification(item: any, now: Date, data: any): any {
  if (!item || item.arquivado === true || item.concluida === true || ["concluida", "cancelada"].includes(String(item.status || ""))) return null;
  const due = safeText(item.prazo, 20);
  if (!due) return null;
  const isRecording = safeText(item.tipo, 80) === "gravacao";
  const context = internalTaskContext(data?.lookups, item);
  const status = safeText(item.status, 80);

  if (status === "em_andamento") {
    if (hasFutureRecordingAgenda(item, now, data)) return null;
    const reminder = internalInProgressTaskReminderStage(due, now);
    if (!reminder) return null;
    return {
      key: `task-progress:${safeText(item.id, 160)}:${due}:${reminder.key}`,
      type: "tarefa",
      title: isRecording ? "Gravação sem nova data agendada" : "Tarefa em andamento · revisar prazo",
      message: [
        safeText(item.titulo || "Tarefa", 260),
        context,
        `Prazo da tarefa: ${formatDateShort(due)} · ${reminder.daysLate} ${reminder.daysLate === 1 ? "dia" : "dias"} em atraso`,
        isRecording
          ? "Sua ação: definir uma nova data de gravação."
          : "Sua ação: revisar o prazo desta tarefa, se necessário.",
      ].filter(Boolean).join("\n"),
      createdAt: now.toISOString(),
      route: `/os/tarefas?tarefa=${encode(item.id)}`,
      priority: "normal",
      requiredModule: "tarefas",
      ownerIds: [...(Array.isArray(item.responsaveis_ids) ? item.responsaveis_ids : []), item.responsavel_id],
      summary: taskDigestSummary(data?.lookups, item, due, "review", reminder.daysLate),
    };
  }

  const reminder = internalTaskReminderStage(due, now);
  if (!reminder) return null;
  const lateDetail = reminder.daysLate > 0 ? ` · ${reminder.daysLate} ${reminder.daysLate === 1 ? "dia" : "dias"} em atraso` : "";
  return {
    key: `task:${safeText(item.id, 160)}:${due}:${reminder.key}`,
    type: "tarefa",
    title: reminder.title,
    message: `${safeText(item.titulo || "Tarefa", 260)}${context ? ` · ${context}` : ""} · Prazo: ${formatDateShort(due)}${lateDetail}`,
    summary: taskDigestSummary(data?.lookups, item, due, reminder.daysLate > 0 ? "late" : "today", reminder.daysLate),
    createdAt: now.toISOString(),
    route: `/os/tarefas?tarefa=${encode(item.id)}`,
    priority: reminder.daysLate > 0 || ["alta", "urgente"].includes(String(item.prioridade || "")) ? "alta" : "normal",
    requiredModule: "tarefas",
    ownerIds: [...(Array.isArray(item.responsaveis_ids) ? item.responsaveis_ids : []), item.responsavel_id],
  };
}

export function eventNotification(row: any, lookups: any): any {
  const command = safeText(row?.comando, 160);
  const entity = safeText(row?.entidade, 120);
  const before = parseJson(row?.dados_anteriores);
  const after = parseJson(row?.dados_posteriores);
  const when = safeText(row?.data_evento || row?.created_date, 100);
  const id = safeText(row?.registro_id, 160);
  const piece = lookups.pieces.get(id) || lookups.pieces.get(safeText(row?.causation_id, 160)) || null;
  const task = entity === "Tarefa" ? (lookups.tasks.get(id) || after) : null;
  const generation = entity === "RoteiroGeracao" ? lookups.scripts.get(id) : null;
  const contractId = safeText(after?.contrato_id || before?.contrato_id || (entity === "Contrato" ? id : ""), 160);
  const contract = contractId ? (lookups.contracts.get(contractId) || (entity === "Contrato" ? { ...before, ...after } : null)) : null;
  const cycleId = safeText(after?.ciclo_mensal_id || task?.ciclo_mensal_id || piece?.ciclo_mensal_id || generation?.ciclo_mensal_id || (entity === "CicloMensal" ? id : ""), 160);
  const cycle = lookups.cycles.get(cycleId) || (entity === "CicloMensal" ? after : null);
  const projectId = safeText(after?.projeto_id || before?.projeto_id || task?.projeto_id || piece?.projeto_id || (entity === "Projeto" ? id : ""), 160);
  const project = lookups.projects?.get(projectId) || (entity === "Projeto" ? { ...before, ...after } : null);
  const clientId = safeText(after?.cliente_id || before?.cliente_id || task?.cliente_id || piece?.cliente_id || generation?.cliente_id || contract?.cliente_id || cycle?.cliente_id || project?.cliente_id || (entity === "Cliente" ? id : ""), 160);
  const client = lookups.clients.get(clientId) || (entity === "Cliente" ? { ...before, ...after } : null);
  const clientName = safeText(client?.nome_fantasia || client?.nome || client?.razao_social, 180);
  const label = safeText(after?.item_title || task?.titulo || piece?.tema_titulo || piece?.nome_peca || (entity === "RoteiroGeracao" ? "Roteiros" : "Entregável"), 180);
  const common: any = {
    key: eventDedupKey(row, entity, id, command),
    createdAt: when,
    requiredModule: eventModule(entity, command),
    ownerIds: [],
  };

  if (task) common.ownerIds = responsibleIds(task);
  else if (piece?.responsavel_id) common.ownerIds = [piece.responsavel_id];
  else if (generation?.nextos_owner_user_id) common.ownerIds = [generation.nextos_owner_user_id];
  else if (entity === "Cliente" && client?.responsavel_interno_id) common.ownerIds = [client.responsavel_interno_id];
  else if (contract?.responsavel_id) common.ownerIds = [contract.responsavel_id];
  else if (client?.responsavel_interno_id && entity === "Contrato") common.ownerIds = [client.responsavel_interno_id];
  else if (cycle) common.ownerIds = responsibleIds(cycle);
  else if (project) common.ownerIds = responsibleIds(project);

  if (command === "roteiro_individual_liberado") {
    const videomaker = (Array.isArray(after?.responsaveis_gravacao_ids) ? after.responsaveis_gravacao_ids : [])
      .map((owner: unknown) => safeText(owner, 160)).filter(Boolean);
    if (!videomaker.length) return null;
    const videoName = safeText(after?.titulo || `Vídeo ${after?.indice_video || "?"}`, 150);
    const recordingDue = safeText(after?.prazo_gravacao, 20);
    const link = safeText(after?.link_roteiro, 1200);
    return {
      ...common,
      key: safeText(row?.correlation_id, 280) || common.key,
      type: "roteiro_pronto_gravacao",
      title: "Roteiro disponível para gravação",
      message: [
        clientName ? `Cliente: ${clientName}` : "",
        `Roteiro: ${videoName}`,
        recordingDue ? `Prazo da gravação: ${formatDateShort(recordingDue)}` : "",
        "Próxima ação: entrar em contato com o cliente e agendar a gravação.",
        link ? `Roteiro: ${link}` : "",
      ].filter(Boolean).join("\n"),
      priority: "alta", requiredModule: "tarefas", ownerIds: videomaker,
      route: `/os/tarefas?tarefa=${encode(after?.tarefa_gravacao_id)}`,
    };
  }
  if (entity === "Cliente") {
    const current = { ...before, ...client, ...after };
    const ownerIds = [current?.responsavel_interno_id].filter(Boolean);
    const route = `/os/clientes?cliente=${encode(id)}`;
    if ((String(row?.acao || "") === "create" || command === "nextos_create_Cliente") && String(current?.status || "lead") === "lead") {
      return {
        ...common,
        ownerIds,
        fallbackRole: "comercial",
        type: "comercial_lead_novo",
        title: "Novo lead",
        message: clientName || safeText(current?.nome || "Novo lead", 180),
        priority: "alta",
        route,
        requiredModule: "clientes",
      };
    }
    if (safeText(before?.responsavel_interno_id, 160) !== safeText(current?.responsavel_interno_id, 160) && ownerIds.length) {
      return {
        ...common,
        ownerIds,
        fallbackRole: "comercial",
        type: "comercial_lead_atribuido",
        title: "Lead atribuído",
        message: clientName || safeText(current?.nome || "Cliente", 180),
        priority: "alta",
        route,
        requiredModule: "clientes",
      };
    }
  }

  if (entity === "Tarefa") {
    const current = { ...before, ...task, ...after };
    const owners = responsibleIds(current);

    if (command === "recording_material_released") {
      // Registros de migracao foram liberados silenciosamente, nao sao novos uploads.
      if (after?.historical_silent_release === true) return null;
      const editingTaskId = safeText(after?.editing_task_id, 160);
      const editingTask = editingTaskId ? lookups.tasks.get(editingTaskId) : null;
      const editingOwners = responsibleIds(editingTask);
      if (!editingTask || !editingOwners.length) return null;
      const materialLabel = safeText(after?.material_label || "Material da gravação", 180);
      const materialUrl = safeText(after?.material_url, 2000);
      const context = internalTaskContext(lookups, {
        ciclo_mensal_id: after?.ciclo_mensal_id || cycleId,
        cliente_id: after?.cliente_id || clientId,
      });
      const linkedPiece = lookups.pieces.get(safeText(after?.peca_conteudo_id, 160));
      const pieceName = safeText(linkedPiece?.nome_peca || linkedPiece?.tema_titulo, 150);
      const editDue = safeText(linkedPiece?.prazo_edicao || after?.prazo_edicao, 20);
      return {
        ...common,
        key: `recording-material:${safeText(after?.ciclo_mensal_id || cycleId, 160)}:${safeText(after?.material_folder_id || after?.material_index, 240)}`,
        ownerIds: editingOwners,
        type: "entregavel_material_edicao",
        title: "Novo material para edição",
        message: [
          materialLabel,
          context,
          pieceName ? `Peça: ${pieceName}` : "",
          editDue ? `Prazo da edição: ${formatDateShort(editDue)}` : "",
          materialUrl ? `Pasta: ${materialUrl}` : "",
        ].filter(Boolean).join("\n"),
        summary: {
          category: "material",
          client: context.replace(/^Cliente:\s*/i, ""),
          task: materialLabel,
          piece: pieceName,
          due: editDue,
          url: materialUrl,
        },
        priority: "alta",
        route: `/os/tarefas?tarefa=${encode(editingTaskId)}`,
        requiredModule: "tarefas",
      };
    }

    const route = `/os/tarefas?tarefa=${encode(id)}`;
    const due = safeText(current?.prazo, 20);
    const context = internalTaskContext(lookups, current);
    const taskMessage = [
      safeText(current?.titulo || "Tarefa", 220),
      context,
      due ? `Prazo: ${formatDateShort(due)}` : "",
    ].filter(Boolean).join("\n");

    if (String(row?.acao || "") === "create" || ["CriarTarefa", "nextos_create_Tarefa"].includes(command)) {
      return { ...common, ownerIds: owners, type: "tarefa_atribuida", title: "Nova tarefa", message: taskMessage, priority: ["alta", "urgente"].includes(String(current?.prioridade || "")) ? "alta" : "normal", route };
    }
    const responsibleEvent = ["responsible_assigned", "responsible_changed"].includes(command)
      || ["responsible_assigned", "responsible_changed"].includes(String(row?.acao || ""));
    if (responsibleEvent && owners.length) {
      // A criação da tarefa já gera "Nova tarefa". O fluxo de escrita também pode
      // emitir responsible_assigned no mesmo instante; não transformar isso em
      // uma segunda notificação para a mesma ação.
      const taskCreatedAt = Date.parse(safeText(current?.created_date, 100));
      const eventAt = Date.parse(when);
      const justCreated = Number.isFinite(taskCreatedAt)
        && Number.isFinite(eventAt)
        && Math.abs(eventAt - taskCreatedAt) <= 2 * 60 * 1000;
      if (justCreated) return null;
      return { ...common, ownerIds: owners, type: "tarefa_atribuida", title: "Tarefa atribuída", message: taskMessage, priority: "alta", route };
    }
    const ownershipTracked = ["responsavel_id", "responsaveis_ids"].some((field) => hasOwn(before, field) || hasOwn(after, field));
    if (ownershipTracked && !sameIds(before, current) && owners.length) {
      return { ...common, ownerIds: owners, type: "tarefa_atribuida", title: "Tarefa atribuída", message: taskMessage, priority: "alta", route };
    }
    const deadlineTracked = hasOwn(before, "prazo") || hasOwn(after, "prazo");
    if (deadlineTracked && safeText(before?.prazo, 20) && safeText(before?.prazo, 20) !== due) {
      return { ...common, ownerIds: owners, type: "tarefa_prazo", title: "Prazo alterado", message: taskMessage, priority: "alta", route };
    }
    const previousTaskStatus = safeText(before?.status || before?.status_anterior, 80);
    const nextTaskStatus = safeText(after?.status || after?.status_novo || current?.status, 80);
    const taskStatusTracked = ["status", "status_anterior"].some((field) => hasOwn(before, field))
      || ["status", "status_novo"].some((field) => hasOwn(after, field));
    const concluded = command === "ConcluirTarefa" || (taskStatusTracked && previousTaskStatus !== "concluida" && nextTaskStatus === "concluida");
    // A gravação pode ser concluída depois de várias liberações parciais.
    // O handoff para edição nasce de cada pasta liberada, não do encerramento
    // da tarefa de gravação; assim não há aviso duplicado no fim do processo.
    if (concluded && String(current?.tipo || "") === "edicao") {
      const nextOwners = nextTaskOwners(lookups.taskList, cycleId, ["revisao", "aprovacao"]);
      const targetOwners = nextOwners.length ? nextOwners : responsibleIds(cycle);
      if (targetOwners.length) return { ...common, ownerIds: targetOwners, type: "tarefa_handoff_revisao", title: "Edição concluída", message: `${safeText(current?.titulo || "Edição", 220)} pronta para revisão/aprovação${context ? ` · ${context}` : ""}`, priority: "alta", route };
    }
  }

  if (entity === "Agenda") {
    const current = { ...before, ...after };
    const owners = responsibleIds(current);
    const agendaLabel = current?.tipo === "gravacao" ? "Gravação" : current?.tipo === "reuniao" ? "Reunião" : current?.tipo === "publicacao" ? "Publicação" : "Compromisso";
    const route = `/os/tarefas?view=agenda&agenda=${encode(id)}`;
    const context = current?.tipo === "gravacao"
      ? recordingClientLine(lookups, current, "Cliente")
      : operationalContext(lookups, current);
    const message = [
      context,
      current?.data ? `Data: ${formatDateShort(current.data)}${current?.hora_inicio ? ` às ${current.hora_inicio}` : ""}` : "",
    ].filter(Boolean).join("\n");
    if (String(row?.acao || "") === "create" || command === "nextos_create_Agenda") {
      return { ...common, ownerIds: owners, type: "agenda_criada", title: agendaLabel === "Gravação" ? "Nova gravação agendada" : `${agendaLabel} agendada`, message, priority: "normal", route };
    }
    if (String(current?.status || "") === "cancelado" && String(before?.status || "") !== "cancelado") {
      return { ...common, ownerIds: owners, type: "agenda_cancelada", title: `${agendaLabel} cancelada`, message, priority: "alta", route };
    }
    if (safeText(before?.data, 20) !== safeText(current?.data, 20) || safeText(before?.hora_inicio, 20) !== safeText(current?.hora_inicio, 20)) {
      return { ...common, ownerIds: owners, type: "agenda_reagendada", title: `${agendaLabel} reagendada`, message, priority: "alta", route };
    }
  }

  if (entity === "CicloMensal") {
    const current = { ...before, ...cycle, ...after };
    const owners = responsibleIds(current);
    const route = `/os/ciclos?ciclo=${encode(id)}`;
    const briefingDue = safeText(lookups.weeklyPlans?.get(id)?.briefingDue, 20);
    const message = [
      clientName ? `Cliente: ${clientName}` : "",
      briefingDue ? `Prazo para briefing e pautas: ${formatDateShort(briefingDue)}` : "",
    ].filter(Boolean).join("\n");
    const previousCycleStatus = safeText(before?.status_do_ciclo || before?.status_anterior || before?.status, 80);
    const nextCycleStatus = safeText(after?.status_do_ciclo || after?.status_novo || after?.status || current?.status_do_ciclo, 80);
    const statusTransition = Boolean(previousCycleStatus && nextCycleStatus && previousCycleStatus !== nextCycleStatus);
    if (statusTransition && nextCycleStatus === "em_andamento") {
      return { ...common, ownerIds: owners, type: "ciclo_iniciado", title: "Ciclo iniciado", message, priority: "normal", route };
    }
    const healthTracked = hasOwn(before, "saude_do_ciclo") || hasOwn(after, "saude_do_ciclo");
    if (healthTracked && String(before?.saude_do_ciclo || "") !== "critico" && String(after?.saude_do_ciclo || current?.saude_do_ciclo || "") === "critico") {
      return { ...common, ownerIds: owners, type: "ciclo_critico", title: "Ciclo em estado crítico", message, priority: "alta", route };
    }
    if (statusTransition && nextCycleStatus === "concluido") {
      return { ...common, ownerIds: owners, type: "ciclo_concluido", title: "Ciclo concluído", message, priority: "normal", route };
    }
  }

  if (entity === "Projeto") {
    const current = { ...before, ...project, ...after };
    const owners = responsibleIds(current);
    const previousStatus = safeText(before?.status || before?.status_anterior, 80);
    const nextStatus = safeText(after?.status || after?.status_novo || current?.status, 80);
    const statusTransition = Boolean(previousStatus && nextStatus && previousStatus !== nextStatus);
    const route = `/os/projetos?projeto=${encode(id)}`;
    const context = operationalContext(lookups, current);
    const deadline = safeText(current?.prazo, 20);
    const message = [context || `Projeto: ${safeText(current?.nome_projeto || "Projeto", 220)}`, deadline ? `Prazo: ${formatDateShort(deadline)}` : ""].filter(Boolean).join("\n");
    const created = String(row?.acao || "") === "create" || command === "nextos_create_Projeto";
    if (created) {
      return {
        ...common,
        ownerIds: owners,
        type: nextStatus === "em_andamento" ? "projeto_iniciado" : "projeto_criado",
        title: nextStatus === "em_andamento" ? "Projeto iniciado" : "Novo projeto",
        message,
        priority: "normal",
        route,
        requiredModule: "projetos",
      };
    }
    if (statusTransition) {
      if (nextStatus === "em_andamento") {
        return { ...common, ownerIds: owners, type: "projeto_iniciado", title: "Projeto iniciado", message, priority: "normal", route, requiredModule: "projetos" };
      }
      if (nextStatus === "aprovacao") {
        return { ...common, ownerIds: owners, type: "projeto_aprovacao", title: "Projeto aguardando aprovação", message, priority: "alta", route, requiredModule: "projetos" };
      }
      if (nextStatus === "concluido") {
        return { ...common, ownerIds: owners, type: "projeto_concluido", title: "Projeto concluído", message, priority: "normal", route, requiredModule: "projetos" };
      }
    }
  }

  if (command === "client_portal_approve_script") {
    const plan = lookups.weeklyPlans?.get(cycleId);
    const newlyReady = plan?.items?.filter((item: any) => item.released
      && item.generationId === id && item.source === "ia") || [];
    const recordingTask = (lookups.taskList || []).find((task: any) =>
      task?.ciclo_mensal_id === cycleId && task?.tipo === "gravacao" && Number(task?.ordem) === 4
      && task?.arquivado !== true)
      || (lookups.taskList || []).find((task: any) =>
        task?.ciclo_mensal_id === cycleId && task?.tipo === "gravacao" && Number(task?.ordem) === 5
        && task?.arquivado !== true);
    const videomaker = responsibleIds(recordingTask);
    if (!newlyReady.length || !videomaker.length) {
      // Preservar o aviso de aprovacao para o supervisor e o historico
      // mesmo quando o pacote legado ainda nao tem vinculo por video.
      return {
        ...common, type: "roteiro_aprovado", title: "Cliente aprovou o roteiro",
        message: [operationalContext(lookups, generation || cycle || after, true, "\n"),
          label ? `Roteiro: ${label}` : "", "O cliente aprovou o roteiro."].filter(Boolean).join("\n"),
        priority: "normal", route: `/os/roteiros?ciclo=${encode(cycleId)}`,
      };
    }
    return {
      ...common,
      key: `script-approved:${id}`,
      ownerIds: [...new Set([...videomaker, ...responsibleIds(cycle)])],
      type: "roteiro_aprovado", title: "Cliente aprovou o roteiro",
      message: [
        clientName ? `Cliente: ${clientName}` : "",
        ...newlyReady.map((item: any) => `${item.title} · Prazo da gravação: ${formatDateShort(item.recordingDue)}`),
        "Próxima ação do videomaker: entrar em contato com o cliente e agendar a gravação.",
        generation?.drive_producao_pdf_url ? `Roteiros: ${safeText(generation.drive_producao_pdf_url, 1000)}` : "",
      ].filter(Boolean).join("\n"), priority: "alta",
      route: `/os/tarefas?tarefa=${encode(recordingTask?.id)}`,
    };
  }
  if (command === "client_portal_request_script_changes") return { ...common, type: "roteiro_ajuste", title: "Cliente solicitou ajuste no roteiro", message: [operationalContext(lookups, generation || cycle || after, true, "\n"), safeText(after?.comentario || "O cliente solicitou alterações no roteiro.", 500), "Sua ação: revisar o ajuste solicitado."].filter(Boolean).join("\n"), priority: "alta", route: `/os/roteiros?ciclo=${encode(cycleId)}` };
  if (command === "client_portal_approve_deliverable") {
    // Nao reabrir uma cobranca antiga quando o cliente ja teve o conteudo publicado.
    if (piece?.arquivado === true || piece?.publicado === true || pieceWorkflowStatus(piece?.status_da_peca) === "publicado" || safeText(piece?.data_publicacao_real, 40)) return null;
    const targetPiece = piece || { id, ciclo_mensal_id: cycleId, ...after };
    const video = isVideoDeliverable(targetPiece);
    const kind = video ? "vídeo" : "entregável";
    const due = safeText(targetPiece?.data_publicacao_prevista || targetPiece?.prazo, 20);
    const publisherOwners = video ? publicationOwnersForPiece(targetPiece, lookups) : [];
    const ownerIds = [...new Set([...common.ownerIds, ...publisherOwners])];
    return {
      ...common, ownerIds,
      // Quem publica pode ter acesso a Tarefas, sem acesso a Pecas. A entrega
      // permanece protegida por responsavel atribuido/supervisor e preferencias.
      requiredModule: video ? "" : common.requiredModule,
      type: "entregavel_aprovado",
      title: `Cliente aprovou o ${kind}`,
      message: [
        operationalContext(lookups, targetPiece || cycle || project, true, "\n"),
        label ? `${video ? "Vídeo" : "Entregável"}: ${label}` : "",
        video && /^\d{4}-\d{2}-\d{2}$/.test(due) ? `Prazo de publicação: ${formatDateShort(due)}` : "",
        video ? "Próxima ação: publicar ou agendar a publicação e registrar no Next OS." : `O cliente aprovou o ${kind}.`,
      ].filter(Boolean).join("\n"),
      priority: video ? "alta" : "normal",
      route: pieceRoute(targetPiece, cycleId),
    };
  }
  if (["client_portal_request_changes", "client_portal_request_deliverable_changes"].includes(command)) {
    const kind = isVideoDeliverable(piece || after) ? "vídeo" : "entregável";
    return { ...common, type: "entregavel_ajuste", title: `Cliente solicitou ajuste no ${kind}`, message: [operationalContext(lookups, piece || cycle || project || after, true, "\n"), label ? `${kind === "vídeo" ? "Vídeo" : "Entregável"}: ${label}` : "", safeText(after?.comentario_cliente || after?.comentario || `O cliente solicitou alterações no ${kind}.`, 500), "Sua ação: revisar e realizar o ajuste solicitado."].filter(Boolean).join("\n"), priority: "alta", route: pieceRoute(piece || { id, ciclo_mensal_id: cycleId }, cycleId) };
  }
  if (command === "client_portal_accept_contract") {
    const acceptedContractId = safeText(after?.contrato_id, 160);
    const acceptedContract = lookups.contracts.get(acceptedContractId) || null;
    const ownerIds = responsibleIds(acceptedContract).length
      ? responsibleIds(acceptedContract)
      : [client?.responsavel_interno_id].filter(Boolean);
    return { ...common, type: "comercial_contrato_aceito", title: `Contrato aceito${clientName ? ` · ${clientName}` : ""}`, message: safeText(after?.item_title || after?.numero_contrato || "Contrato aceito eletronicamente pelo Portal do Cliente.", 240), priority: "alta", route: acceptedContractId ? `/os/contratos?contrato=${encode(acceptedContractId)}` : "/os/contratos", requiredModule: "contratos", ownerIds, fallbackRole: "comercial" };
  }
  if (entity === "Contrato" && String(row?.acao || "") === "update") {
    const current = { ...before, ...contract, ...after };
    if (String(before?.status_contrato || "") !== "ativo" && String(current?.status_contrato || "") === "ativo") {
      const ownerIds = responsibleIds(current).length ? responsibleIds(current) : [client?.responsavel_interno_id].filter(Boolean);
      return { ...common, type: "comercial_contrato_ativado", title: `Contrato ativado${clientName ? ` · ${clientName}` : ""}`, message: safeText(current?.nome_contrato || "Contrato", 220), priority: "alta", route: `/os/contratos?contrato=${encode(id)}`, requiredModule: "contratos", ownerIds, fallbackRole: "comercial" };
    }
  }
  if (command === "social_publication_published") return { ...common, type: "publicacao", title: `Conteúdo publicado${clientName ? ` · ${clientName}` : ""}`, message: label || "Publicação concluída", priority: "normal", route: pieceRoute(piece, piece?.ciclo_mensal_id), requiredModule: "pecas" };
  return null;
}

function pieceWorkflowStatus(value: unknown) {
  const status = safeText(value, 80);
  if (["briefing", "roteiro", "revisao_interna", "revisao"].includes(status)) return "producao";
  if (status === "aprovacao") return "aguardando_aprovacao";
  return status || "producao";
}

function scriptClientPdfUrl(item: any) {
  const clientUrl = safeText(item?.drive_cliente_pdf_url, 5000);
  if (clientUrl) return clientUrl;
  const productionUrl = safeText(item?.drive_producao_pdf_url, 5000);
  return productionUrl ? "" : safeText(item?.drive_pdf_url, 5000);
}

function scriptApprovalStatus(value: unknown) {
  const status = safeText(value, 80);
  return ["aguardando_cliente", "ajuste_solicitado", "aprovado"].includes(status) ? status : "aguardando_cliente";
}

function isVideoDeliverable(item: any) {
  return ["video_curto", "reels", "storytelling", "video_institucional"].includes(safeText(item?.tipo_de_peca, 80));
}

function portalItemsForClient(data: any, client: any, now: Date, company: any = null, mode = "scheduled_notification_mirror", hours: unknown = null): MirrorNotificationItem[] {
  const clientId = safeText(client?.id, 120);
  const cycles = data.cycles.filter((item: any) => safeText(item.cliente_id, 120) === clientId && item.arquivado !== true && item.status_do_ciclo !== "cancelado");
  const cycleIds = new Set(cycles.map((item: any) => safeText(item.id, 120)));
  const contractIds = new Set(cycles.map((item: any) => safeText(item.contrato_id, 120)).filter(Boolean));
  const items: MirrorNotificationItem[] = [];
  const portalCompanyName = safeText(client?.nome_fantasia || client?.nome || client?.razao_social, 180);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);

  for (const script of data.scripts) {
    if (safeText(script.cliente_id, 120) !== clientId && !cycleIds.has(safeText(script.ciclo_mensal_id, 120))) continue;
    if (!scriptClientPdfUrl(script) || scriptApprovalStatus(script.aprovacao_cliente_status) !== "aguardando_cliente") continue;
    const titles = Array.isArray(script.titulos)
      ? script.titulos.map((value: unknown) => safeText(value, 180)).filter(Boolean).slice(0, 12)
      : [];
    const knownAt = safeText(script.aprovacao_cliente_atualizado_em || script.drive_cliente_pdf_saved_at || script.gerado_em, 80);
    const reminder = approvalReminderStage(knownAt, now);
    const context = operationalContext(data.lookups, script, false, "\n");
    items.push({
      key: reminder.key === "initial" ? `portal:script:${script.id}:${knownAt}` : `portal:script:${script.id}:${knownAt}:${reminder.key}`,
      type: "roteiro_aprovacao_pendente",
      title: reminder.daysWaiting > 0 ? "Lembrete: roteiro aguardando aprovação" : "Roteiro disponível para aprovação",
      message: [
        context,
        "Roteiros:",
        ...(titles.length ? titles.map((title: string) => `• ${title}`) : ["• Roteiros do período"]),
        reminder.daysWaiting > 0 ? `Status: aguardando há ${reminder.daysWaiting} ${reminder.daysWaiting === 1 ? "dia" : "dias"}` : "Status: aguardando aprovação",
      ].filter(Boolean).join("\n"),
      createdAt: now.toISOString(),
      priority: "alta",
    });
  }

  for (const piece of data.pieces) {
    if (safeText(piece.cliente_id, 120) !== clientId && !cycleIds.has(safeText(piece.ciclo_mensal_id, 120))) continue;
    if (piece.arquivado === true || piece.status_da_peca === "cancelado") continue;
    const status = pieceWorkflowStatus(piece.status_da_peca);
    const label = safeText(piece.tema_titulo || piece.nome_peca || "Entregável", 220);
    if (status === "aguardando_aprovacao") {
      const video = isVideoDeliverable(piece);
      const knownAt = safeText(piece.status_recalculado_em || piece.status_override_em || piece.updated_date || piece.created_date, 80);
      const reminder = approvalReminderStage(knownAt, now);
      const context = operationalContext(data.lookups, piece, false, "\n");
      items.push({
        key: reminder.key === "initial" ? `portal:piece:approval:${piece.id}:${knownAt}` : `portal:piece:approval:${piece.id}:${knownAt}:${reminder.key}`,
        type: "entregavel_aprovacao_pendente",
        title: reminder.daysWaiting > 0
          ? `Lembrete: ${video ? "vídeo" : "entregável"} aguardando aprovação`
          : (video ? "Novo vídeo disponível para aprovação" : "Entregável disponível para aprovação"),
        message: [
          context,
          `${video ? "Vídeo" : "Entregável"}: ${label}`,
          reminder.daysWaiting > 0 ? `Aguardando há ${reminder.daysWaiting} ${reminder.daysWaiting === 1 ? "dia" : "dias"}` : "Aguardando aprovação",
        ].filter(Boolean).join("\n"),
        createdAt: now.toISOString(),
        priority: "alta",
      });
    } else if (status === "publicado" && piece.data_publicacao_real && String(piece.data_publicacao_real) >= fortalezaDate(new Date(internalNotificationEventSince(now, Array.isArray(company?.feriados_cobranca) ? company.feriados_cobranca : [], hours)))) {
      items.push({
        key: `portal:piece:published:${piece.id}:${piece.data_publicacao_real}`,
        type: "publicacao",
        title: "Conteúdo publicado",
        message: label,
        createdAt: safeText(piece.updated_date || `${piece.data_publicacao_real}T12:00:00.000Z`, 80),
        priority: "normal",
      });
    }
  }

  for (const project of data.projects) {
    if (safeText(project.cliente_id, 120) !== clientId || project.arquivado === true || String(project.status || "") !== "aprovacao") continue;
    const knownAt = safeText(project.updated_date || project.created_date, 80);
    const reminder = approvalReminderStage(knownAt, now);
    const context = operationalContext(data.lookups, project, false, "\n");
    items.push({
      key: `portal:project:approval:${project.id}:${knownAt}:${reminder.key}`,
      type: "projeto_aprovacao_pendente",
      title: reminder.daysWaiting > 0 ? "Lembrete: projeto aguardando aprovação" : "Projeto aguardando aprovação",
      message: [
        context || `Projeto: ${safeText(project.nome_projeto || "Projeto", 220)}`,
        reminder.daysWaiting > 0 ? `Aguardando há ${reminder.daysWaiting} ${reminder.daysWaiting === 1 ? "dia" : "dias"}` : "Aguardando aprovação",
      ].filter(Boolean).join("\n"),
      createdAt: now.toISOString(),
      priority: "alta",
    });
  }

  for (const agenda of data.agenda) {
    const agendaClientId = safeText(agenda.cliente_id, 120) || safeText(data.cycleById.get(safeText(agenda.ciclo_mensal_id, 120))?.cliente_id, 120);
    if (agendaClientId !== clientId || agenda.arquivado === true || ["realizado", "cancelado"].includes(String(agenda.status || "")) || !agenda.data) continue;
    if (safeText(agenda.tipo, 80) !== "gravacao") continue;

    const date = safeText(agenda.data, 20);
    const time = safeText(agenda.hora_inicio, 20);
    const scheduleEvent = latestRecordingScheduleEvent(data.events, agenda);
    const knownAt = safeText(scheduleEvent?.at || agenda.updated_date || agenda.created_date, 100);
    const recentThreshold = internalNotificationEventSince(now, Array.isArray(company?.feriados_cobranca) ? company.feriados_cobranca : [], hours);

    if (scheduleEvent?.at && scheduleEvent.at >= recentThreshold) {
      items.push({
        key: `portal:recording:${agenda.id}:schedule:${scheduleEvent.id || scheduleEvent.at}`,
        type: "agenda_gravacao",
        title: scheduleEvent.kind === "rescheduled" ? "Gravação reagendada" : "Nova gravação agendada",
        message: [
          portalCompanyName ? `Empresa: ${portalCompanyName}` : "",
          `Data: ${formatDateShort(date)}${time ? ` às ${time}` : ""}`,
        ].filter(Boolean).join("\n"),
        createdAt: scheduleEvent.at,
        priority: scheduleEvent.kind === "rescheduled" ? "alta" : "normal",
      });
    } else if (!scheduleEvent && safeText(agenda.created_date, 100) >= recentThreshold) {
      items.push({
        key: `portal:recording:${agenda.id}:schedule:${safeText(agenda.created_date, 100)}`,
        type: "agenda_gravacao",
        title: "Nova gravação agendada",
        message: [
          portalCompanyName ? `Empresa: ${portalCompanyName}` : "",
          `Data: ${formatDateShort(date)}${time ? ` às ${time}` : ""}`,
        ].filter(Boolean).join("\n"),
        createdAt: safeText(agenda.created_date, 100),
        priority: "normal",
      });
    }

    if (time && knownAt) {
      const reminder = portalRecordingReminderStage(date, time, knownAt, now, "portal");
      if (reminder) {
        items.push({
          key: `portal:recording:${agenda.id}:${date}:${time}:${reminder.key}`,
          type: "agenda_gravacao",
          title: reminder.title,
          message: [
            portalCompanyName ? `Empresa: ${portalCompanyName}` : "",
            `Data: ${formatDateShort(date)} às ${time}`,
          ].filter(Boolean).join("\n"),
          createdAt: now.toISOString(),
          priority: reminder.priority,
        });
      }
    }
  }

  const recentPortalEventSince = internalNotificationEventSince(now, Array.isArray(company?.feriados_cobranca) ? company.feriados_cobranca : [], hours);
  for (const event of data.events) {
    if (safeText(event?.entidade, 120) !== "Agenda" || safeText(event?.data_evento || event?.created_date, 100) < recentPortalEventSince) continue;
    const before = parseJson(event?.dados_anteriores);
    const after = parseJson(event?.dados_posteriores);
    const eventClientId = safeText(after?.cliente_id || before?.cliente_id || data.cycleById.get(safeText(after?.ciclo_mensal_id || before?.ciclo_mensal_id, 120))?.cliente_id, 120);
    if (eventClientId !== clientId) continue;
    const cancelled = String(after?.status || "") === "cancelado" && String(before?.status || "") !== "cancelado";
    if (!cancelled) continue;
    const label = after?.tipo === "gravacao" ? "Gravação" : after?.tipo === "reuniao" ? "Reunião" : after?.tipo === "publicacao" ? "Publicação" : "Compromisso";
    items.push({
      key: `portal:agenda:cancelled:${safeText(event?.id || event?.correlation_id || event?.registro_id, 240)}`,
      type: "agenda",
      title: `${label} cancelada`,
      message: `${safeText(after?.titulo || before?.titulo || label, 220)}${after?.data || before?.data ? ` · ${formatDateShort(after?.data || before?.data)}` : ""}${after?.hora_inicio || before?.hora_inicio ? ` às ${after?.hora_inicio || before?.hora_inicio}` : ""}`,
      createdAt: safeText(event?.data_evento || event?.created_date, 80) || now.toISOString(),
      priority: "alta",
    });
  }

  for (const finance of data.finance) {
    const financeClientId = safeText(finance.cliente_id, 120);
    if (financeClientId !== clientId && !contractIds.has(safeText(finance.contrato_id, 120)) && !cycleIds.has(safeText(finance.ciclo_mensal_id, 120))) continue;
    if (finance.arquivado === true || String(finance.natureza || "") !== "conta_receber" || ["pago", "cancelado"].includes(String(finance.status_pagamento || ""))) continue;
    const due = safeText(finance.data_vencimento, 20);
    if (!due) continue;
    const reminder = portalFinanceReminderStage(due, now, Array.isArray(company?.feriados_cobranca) ? company.feriados_cobranca : []);
    if (!reminder) continue;
    const financeLabel = clientFinanceDescription(finance);
    const detail = [
      financeLabel.amount ? `em aberto ${financeLabel.amount}` : "",
      `vencimento ${formatDateShort(due)}`,
      reminder.detail,
    ].filter(Boolean).join(" · ");
    items.push({
      key: `portal:finance:${finance.id}:${due}:${reminder.key}`,
      type: "financeiro",
      title: reminder.title,
      message: `${financeLabel.description}${operationalContext(data.lookups, finance, false) ? ` · ${operationalContext(data.lookups, finance, false)}` : ""} · ${detail}`,
      createdAt: now.toISOString(),
      priority: reminder.priority,
    });
  }

  for (const document of data.contractDocuments) {
    if (safeText(document.cliente_id, 120) !== clientId || document.status_documento !== "emitido") continue;
    const accepted = data.acceptedDocumentIds.has(safeText(document.id, 120));
    if (accepted) continue;
    items.push({
      key: `portal:contract:${document.id}:${safeText(document.document_version, 120)}`,
      type: "contrato",
      title: "Contrato disponível para aceite",
      message: safeText(document.nome_contrato || document.numero_contrato || "Contrato", 220),
      createdAt: safeText(document.generated_at, 80),
      priority: "alta",
    });
  }

  const instantPortalItem = (item: MirrorNotificationItem) => item.key.includes(":schedule:") || item.key.startsWith("portal:agenda:cancelled:");
  const eventHandoffCutoff = new Date(now.getTime() - 2 * 60 * 1000).toISOString();
  const scopedItems = mode === "event_notification_mirror"
    ? items.filter(instantPortalItem)
    : items.filter((item) => !instantPortalItem(item) || safeText(item.createdAt, 100) <= eventHandoffCutoff);

  return scopedItems
    .filter((item, index, all) => all.findIndex((candidate) => candidate.key === item.key) === index)
    .sort((a, b) => {
      const priority = { alta: 2, normal: 1 };
      const diff = (priority[b.priority as keyof typeof priority] || 0) - (priority[a.priority as keyof typeof priority] || 0);
      return diff || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
}

function approvalItemsForProfile(data: any, now: Date) {
  const items: any[] = [];

  for (const script of data.scripts) {
    if (!scriptClientPdfUrl(script) || scriptApprovalStatus(script.aprovacao_cliente_status) !== "aguardando_cliente") continue;
    const knownAt = safeText(script.aprovacao_cliente_atualizado_em || script.drive_cliente_pdf_saved_at || script.gerado_em, 80);
    const reminder = approvalReminderStage(knownAt, now);
    const cycle = data.lookups.cycles.get(safeText(script.ciclo_mensal_id, 120));
    const owners = script.nextos_owner_user_id ? [script.nextos_owner_user_id] : responsibleIds(cycle);
    const titles = Array.isArray(script.titulos)
      ? script.titulos.map((value: unknown) => safeText(value, 180)).filter(Boolean).slice(0, 12)
      : [];
    const context = operationalContext(data.lookups, script, true, "\n");
    items.push({
      key: `approval:script:${script.id}:${knownAt}:${reminder.key}`,
      type: "roteiro_aprovacao_pendente",
      title: "Cliente ainda não aprovou o roteiro",
      message: [
        context,
        "Roteiros:",
        ...(titles.length ? titles.map((title: string) => `• ${title}`) : ["• Roteiros do período"]),
        reminder.daysWaiting > 0 ? `Status: enviado para aprovação há ${reminder.daysWaiting} ${reminder.daysWaiting === 1 ? "dia" : "dias"}` : "Status: enviado para aprovação",
        "Sua ação: acompanhar a aprovação com o cliente.",
      ].filter(Boolean).join("\n"),
      createdAt: now.toISOString(),
      route: `/os/roteiros?ciclo=${encode(script.ciclo_mensal_id)}`,
      priority: "alta",
      requiredModule: "roteiros_ia",
      ownerIds: owners,
    });
  }

  for (const piece of data.pieces) {
    if (piece.arquivado === true || pieceWorkflowStatus(piece.status_da_peca) !== "aguardando_aprovacao") continue;
    const knownAt = safeText(piece.status_recalculado_em || piece.status_override_em || piece.updated_date || piece.created_date, 80);
    const reminder = approvalReminderStage(knownAt, now);
    const cycle = data.lookups.cycles.get(safeText(piece.ciclo_mensal_id, 120));
    const project = data.lookups.projects.get(safeText(piece.projeto_id, 120));
    const owners = responsibleIds(piece).length ? responsibleIds(piece) : (responsibleIds(cycle).length ? responsibleIds(cycle) : responsibleIds(project));
    const label = safeText(piece.tema_titulo || piece.nome_peca || "Entregável", 220);
    const kind = isVideoDeliverable(piece) ? "Vídeo" : "Entregável";
    const context = operationalContext(data.lookups, piece, true, "\n");
    items.push({
      key: `approval:piece:${piece.id}:${knownAt}:${reminder.key}`,
      type: "entregavel_aprovacao_pendente",
      title: `Cliente ainda não aprovou o ${kind.toLocaleLowerCase("pt-BR")}`,
      message: [
        context,
        `${kind}: ${label}`,
        reminder.daysWaiting > 0 ? `Enviado para aprovação há ${reminder.daysWaiting} ${reminder.daysWaiting === 1 ? "dia" : "dias"}` : "Enviado para aprovação",
        "Sua ação: acompanhar a aprovação com o cliente.",
      ].filter(Boolean).join("\n"),
      createdAt: now.toISOString(),
      route: pieceRoute(piece, piece.ciclo_mensal_id),
      priority: "alta",
      requiredModule: "pecas",
      ownerIds: owners,
    });
  }

  for (const project of data.projects) {
    if (project.arquivado === true || String(project.status || "") !== "aprovacao") continue;
    const knownAt = safeText(project.updated_date || project.created_date, 80);
    const reminder = approvalReminderStage(knownAt, now);
    const context = operationalContext(data.lookups, project, true, "\n");
    items.push({
      key: `approval:project:${project.id}:${knownAt}:${reminder.key}`,
      type: "projeto_aprovacao_pendente",
      title: "Cliente ainda não aprovou o projeto",
      message: [
        context || `Projeto: ${safeText(project.nome_projeto || "Projeto", 220)}`,
        reminder.daysWaiting > 0 ? `Enviado para aprovação há ${reminder.daysWaiting} ${reminder.daysWaiting === 1 ? "dia" : "dias"}` : "Enviado para aprovação",
        "Sua ação: acompanhar a aprovação com o cliente.",
      ].filter(Boolean).join("\n"),
      createdAt: now.toISOString(),
      route: `/os/projetos?projeto=${encode(project.id)}`,
      priority: "alta",
      requiredModule: "projetos",
      ownerIds: responsibleIds(project),
    });
  }

  return items;
}
function internalItemsForProfile(data: any, profile: any, now: Date, extraHolidays: string[] = [], mode = "scheduled_notification_mirror", hours: unknown = null): MirrorNotificationItem[] {
  // Eventos ocorridos durante a janela de silêncio precisam sobreviver até o próximo
  // horário comercial. A deduplicação impede reenvio do que já foi entregue.
  const since = internalNotificationEventSince(now, extraHolidays, hours);
  const role = normalizeRole(profile.papel) || "producao";
  const eventItems = data.events
    .filter((row: any) => {
      const occurredAt = safeText(row.data_evento || row.created_date, 100);
      if (occurredAt >= since) return true;
      // Creditos podem suspender workers por dias. Reprocessar somente
      // aprovacao recente de video ainda nao publicado; chaves ja enviadas
      // continuam idempotentes na tabela WhatsAppNotificationDelivery.
      const replaySince = new Date(now.getTime() - 14 * 86400000).toISOString();
      return row?.comando === "client_portal_approve_deliverable"
        && occurredAt >= replaySince
        && isApprovedVideoPendingPublication(data.lookups.pieces.get(safeText(row.registro_id, 160)));
    })
    .map((row: any) => eventNotification(row, data.lookups))
    .filter(Boolean);
  const agendaItems = canAccessModule(profile, "tarefas") ? data.agenda.map((item: any) => agendaNotification(item, now, data)).filter(Boolean) : [];
  const hasPiecesByCycle = new Set(data.pieces.filter((piece: any) => piece.arquivado !== true && isVideoDeliverable(piece))
    .map((piece: any) => safeText(piece.ciclo_mensal_id, 160)).filter(Boolean));
  const approvedVideosByCycle = new Set(data.pieces.filter((piece: any) =>
    isApprovedVideoPendingPublication(piece)
    && /^\d{4}-\d{2}-\d{2}$/.test(safeText(piece.data_publicacao_prevista || piece.prazo, 20)))
    .map((piece: any) => safeText(piece.ciclo_mensal_id, 160)).filter(Boolean));
  const sendDigest = mode !== "event_notification_mirror" && isDailyDigestTime(now, extraHolidays, hours);
  const weeklyScriptCycles = new Set([...data.weeklyPlans.entries()]
    .filter(([, plan]: any) => plan?.total > 0).map(([cycleId]: any) => cycleId));
  const taskItems = canAccessModule(profile, "tarefas") && sendDigest
    ? data.tasks.filter((item: any) =>
        !(item.tipo === "edicao" && !item.peca_conteudo_id && hasPiecesByCycle.has(safeText(item.ciclo_mensal_id, 160)))
        && !(item.tipo === "roteiro" && !item.peca_conteudo_id && weeklyScriptCycles.has(safeText(item.ciclo_mensal_id, 160)))
        && !(item.tipo === "publicacao" && !item.peca_conteudo_id && approvedVideosByCycle.has(safeText(item.ciclo_mensal_id, 160))))
      .map((item: any) => dailyTaskNotification(item, now, data, extraHolidays, hours)).filter(Boolean)
    : [];
  const weeklyItems = canAccessModule(profile, "tarefas") && sendDigest
    ? [...data.weeklyPlans.entries()].flatMap(([cycleId, plan]: any) => {
      const owner = data.tasks.find((task: any) => safeText(task.ciclo_mensal_id, 160) === cycleId
        && task.tipo === "roteiro" && task.arquivado !== true && !task.peca_conteudo_id);
      if (!owner) return [];
      return plan.items.map((item: any) =>
        weeklyRoteiroReminder(item, cycleId, responsibleIds(owner), now, data.lookups, extraHolidays, hours)).filter(Boolean);
    })
    : [];
  const pieceItems = canAccessModule(profile, "tarefas") && sendDigest
    ? data.pieces.map((piece: any) => pieceEditingDigestNotification(piece, now, data, extraHolidays, hours)).filter(Boolean)
    : [];
  const publicationItems = (canAccessModule(profile, "tarefas") || canAccessModule(profile, "pecas")) && sendDigest
    ? data.pieces.map((piece: any) => publicationPendingNotification(piece, now, data, extraHolidays, hours)).filter(Boolean)
    : [];
  const financeItems = canAccessModule(profile, "financeiro") ? data.finance.map((item: any) => financeNotification(item, now, data)).filter(Boolean) : [];
  const approvalItems = approvalItemsForProfile(data, now);

  const eventHandoffCutoff = new Date(now.getTime() - 2 * 60 * 1000).toISOString();
  const scheduledEventItems = eventItems.filter((item: any) => safeText(item?.createdAt, 100) <= eventHandoffCutoff);
  const sourceItems = mode === "event_notification_mirror"
    ? eventItems
    : [...agendaItems, ...taskItems, ...weeklyItems, ...pieceItems, ...publicationItems, ...financeItems, ...approvalItems, ...scheduledEventItems];

  return sourceItems
    .filter((item: any) => !item.requiredModule || canAccessModule(profile, item.requiredModule))
    .filter((item: any) => profileWantsWhatsAppItem(profile, item))
    .filter((item: any) => canReceiveInternalItem(profile, role, item))
    .filter((item: any, index: number, all: any[]) => all.findIndex((candidate: any) => candidate.key === item.key) === index)
    .map((item: any) => ({
      key: item.key,
      type: item.type,
      title: item.title,
      message: item.message,
      createdAt: item.createdAt,
      route: item.route,
      priority: item.priority,
      ...(item.summary ? { summary: item.summary } : {}),
    }))
    .sort((a: any, b: any) => {
      const priority = { alta: 2, normal: 1 };
      const diff = (priority[b.priority as keyof typeof priority] || 0) - (priority[a.priority as keyof typeof priority] || 0);
      return diff || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
}

async function loadTenantData(entities: any, empresaId: string, company: any = null) {
  const [users, clients, contracts, cycles, projects, pieces, scripts, agenda, tasks, finance, events, contractDocuments, acceptances, catalogs, manualScripts] = await Promise.all([
    entities.UsuarioAcesso.filter({ empresa_id: empresaId, status: "ativo", arquivado: false }, "nome", 500).catch(() => []),
    entities.Cliente.filter({ empresa_id: empresaId }, "nome", 500).catch(() => []),
    entities.Contrato?.filter ? entities.Contrato.filter({ empresa_id: empresaId }, "-updated_date", 500).catch(() => []) : Promise.resolve([]),
    entities.CicloMensal.filter({ empresa_id: empresaId }, "-mes_referencia", 500).catch(() => []),
    entities.Projeto?.filter ? entities.Projeto.filter({ empresa_id: empresaId }, "-updated_date", 500).catch(() => []) : Promise.resolve([]),
    entities.PecaConteudo.filter({ empresa_id: empresaId }, "-updated_date", 800).catch(() => []),
    entities.RoteiroGeracao.filter({ empresa_id: empresaId }, "-gerado_em", 500).catch(() => []),
    entities.Agenda.filter({ empresa_id: empresaId }, "data", 800).catch(() => []),
    entities.Tarefa.filter({ empresa_id: empresaId }, "prazo", 800).catch(() => []),
    entities.Financeiro.filter({ empresa_id: empresaId }, "data_vencimento", 800).catch(() => []),
    // Separar eventos operacionais dos milhares de webhooks tecnicos evita
    // perder liberacoes do fim de semana antes da primeira segunda-feira util.
    Promise.all([
      entities.EventoSistema.filter({ empresa_id: empresaId }, "-data_evento", 500).catch(() => []),
      entities.EventoSistema.filter({ empresa_id: empresaId, comando: "recording_material_released" }, "-data_evento", 500).catch(() => []),
      // Liberação manual de roteiro feita no fim de semana também precisa
      // sobreviver à avalanche de eventos técnicos de WhatsApp.
      entities.EventoSistema.filter({ empresa_id: empresaId, comando: "roteiro_individual_liberado" }, "-data_evento", 500).catch(() => []),
      entities.EventoSistema.filter({ empresa_id: empresaId, entidade: "Tarefa" }, "-data_evento", 250).catch(() => []),
      entities.EventoSistema.filter({ empresa_id: empresaId, entidade: "PecaConteudo" }, "-data_evento", 250).catch(() => []),
      // Consulta por comando para garantir a recuperacao da aprovacao mesmo
      // quando milhares de eventos tecnicos ocupam as janelas por entidade.
      entities.EventoSistema.filter({ empresa_id: empresaId, comando: "client_portal_approve_deliverable" }, "-data_evento", 250).catch(() => []),
      entities.EventoSistema.filter({ empresa_id: empresaId, entidade: "RoteiroGeracao" }, "-data_evento", 250).catch(() => []),
    ]).then((groups: any[][]) => {
      const unique = new Map<string, any>();
      for (const row of groups.flat()) if (row?.id) unique.set(String(row.id), row);
      return [...unique.values()];
    }),
    entities.ContratoDocumento.filter({ empresa_id: empresaId, status_documento: "emitido" }, "-generated_at", 500).catch(() => []),
    entities.ContratoAceiteEletronico.filter({ empresa_id: empresaId, status: "aceito" }, "-aceito_em", 500).catch(() => []),
    entities.Catalogo?.filter
      ? entities.Catalogo.filter({ empresa_id: empresaId }, "-updated_date", 500).catch(() => [])
      : Promise.resolve([]),
    entities.RoteiroControle?.filter
      ? entities.RoteiroControle.filter({ empresa_id: empresaId }, "-created_date", 500).catch(() => [])
      : Promise.resolve([]),
  ]);

  const normalized = {
    users: Array.isArray(users) ? users : [],
    clients: Array.isArray(clients) ? clients : [],
    contracts: Array.isArray(contracts) ? contracts : [],
    cycles: Array.isArray(cycles) ? cycles : [],
    projects: Array.isArray(projects) ? projects : [],
    pieces: Array.isArray(pieces) ? pieces : [],
    scripts: Array.isArray(scripts) ? scripts : [],
    agenda: Array.isArray(agenda) ? agenda : [],
    tasks: Array.isArray(tasks) ? tasks : [],
    finance: Array.isArray(finance) ? finance : [],
    events: Array.isArray(events) ? events : [],
    contractDocuments: Array.isArray(contractDocuments) ? contractDocuments : [],
    acceptances: Array.isArray(acceptances) ? acceptances : [],
    catalogs: Array.isArray(catalogs) ? catalogs : [],
    manualScripts: Array.isArray(manualScripts) ? manualScripts : [],
  };
  const cycleById = new Map(normalized.cycles.map((item: any) => [safeText(item.id, 120), item]));
  const catalogById = new Map(normalized.catalogs.map((item: any) => [safeText(item.id, 120), item]));
  const weeklyPlans = new Map(normalized.cycles.filter((cycle: any) =>
    cycle.arquivado !== true && !["cancelado", "concluido"].includes(String(cycle.status_do_ciclo || "")))
    .map((cycle: any) => [safeText(cycle.id, 160), buildWeeklyScriptPlan({
      cycle, product: catalogById.get(safeText(cycle.produto_id, 120)),
      tasks: normalized.tasks, pieces: normalized.pieces,
      generations: normalized.scripts, manual: normalized.manualScripts,
      holidays: Array.isArray(company?.feriados_cobranca) ? company.feriados_cobranca : [],
      agencyHours: company?.horarios_funcionamento,
    })]));
  return {
    ...normalized,
    cycleById, weeklyPlans,
    acceptedDocumentIds: new Set(normalized.acceptances.map((item: any) => safeText(item.contrato_documento_id, 120)).filter(Boolean)),
    lookups: {
      clients: new Map(normalized.clients.map((item: any) => [safeText(item.id, 120), item])),
      contracts: new Map(normalized.contracts.map((item: any) => [safeText(item.id, 120), item])),
      cycles: cycleById,
      projects: new Map(normalized.projects.map((item: any) => [safeText(item.id, 120), item])),
      pieces: new Map(normalized.pieces.map((item: any) => [safeText(item.id, 120), item])),
      scripts: new Map(normalized.scripts.map((item: any) => [safeText(item.id, 120), item])),
      tasks: new Map(normalized.tasks.map((item: any) => [safeText(item.id, 120), item])),
      taskList: normalized.tasks, weeklyPlans,
    },
  };
}

async function processTenant(
  entities: any,
  empresaId: string,
  deps: ProcessWhatsAppNotificationsDependencies,
  now: Date,
  mode = "scheduled_notification_mirror",
) {
  const company = await entities.Empresa.get(empresaId).catch(() => null);
  if (!company || company.arquivado === true || company.status !== "ativa" || !planHasCapability(company.plano, "whatsapp")) {
    return { empresaId, internalSent: 0, portalSent: 0, skipped: "plan_not_available" };
  }
  const data = await loadTenantData(entities, empresaId, company);
  const envGet = deps.envGet || Deno.env.get;
  const fetchImpl = deps.fetchImpl || fetch;
  const origin = nextOSPublicOrigin(envGet);
  let internalSent = 0;
  let portalSent = 0;
  const notificationHolidays = Array.isArray(company?.feriados_cobranca) ? company.feriados_cobranca : [];
  const agencyHours = company?.horarios_funcionamento || null;

  for (const profile of data.users) {
    if (profile?.whatsapp_notificacoes_habilitadas !== true) continue;
    const phone = safeText(profile.whatsapp_numero_autorizado, 120);
    if (!phone) continue;
    const items = internalItemsForProfile(data, profile, now, notificationHolidays, mode, agencyHours)
      .filter((item: any) => canSendInternalNotificationNow(item, now, notificationHolidays, agencyHours));
    if (!items.length) continue;
    const firstRoute = safeText(items[0]?.route, 500);
    const result = await sendNotificationBatch({
      entities,
      empresaId,
      audience: "internal",
      recipientId: safeText(profile.id, 120),
      phone,
      items,
      groupInternal: true,
      internalOrigin: items.length === 1 && firstRoute ? `${origin}${firstRoute}` : `${origin}/os`,
      envGet,
      fetchImpl,
      now,
    });
    internalSent += Number(result.sent || 0);
  }

  for (const client of data.clients) {
    if (client?.arquivado === true || client?.status !== "ativo" || !safeText(client.telefone_whatsapp, 120)) continue;
    const items = portalItemsForClient(data, client, now, company, mode, agencyHours)
      .filter((item: any) => item.type === "financeiro"
        ? isBillingBusinessWindow(now, notificationHolidays)
        : isAgencyBusinessWindow(now, notificationHolidays, agencyHours));
    if (!items.length) continue;
    const anchorCycle = data.cycles.find((cycle: any) => safeText(cycle.cliente_id, 120) === safeText(client.id, 120) && cycle.arquivado !== true && cycle.status_do_ciclo !== "cancelado");
    const access = anchorCycle
      ? await ensureClientPortalAccess(entities, empresaId, client, anchorCycle, envGet).catch(() => null)
      : null;
    const sendItems = access?.portalUrl
      ? items
      : items.filter((item: any) => safeText(item?.type, 120).includes("aprovacao_pendente"));
    if (!sendItems.length || (anchorCycle && access?.pinConfigured === false)) continue;
    const result = await sendNotificationBatch({
      entities,
      empresaId,
      audience: "portal",
      recipientId: safeText(client.id, 120),
      phone: safeText(client.telefone_whatsapp, 120),
      items: sendItems,
      portalUrl: access?.portalUrl || "",
      initialPin: access?.initialPin || "",
      recipientLabel: safeText(client.nome_fantasia || client.nome || client.razao_social || "Cliente", 160),
      envGet,
      fetchImpl,
      now,
    });
    portalSent += Number(result.sent || 0);
  }

  return { empresaId, internalSent, portalSent };
}

export async function handleRequest(request: Request, dependencies: ProcessWhatsAppNotificationsDependencies = {}) {
  const deps = { ...defaultDependencies, ...dependencies };
  const base44 = (deps.createClient || createClientFromRequest)(request);
  try {
    const body = await request.json().catch(() => ({})) as Record<string, any>;
    const entityHook = body?.event?.entity_name === "EventoSistema" && body?.event?.type === "create";
    const mode = safeText(body?.mode, 80) || (entityHook ? "event_notification_mirror" : "");
    if (!["scheduled_notification_mirror", "event_notification_mirror", "manual_notification_mirror"].includes(mode)) {
      return Response.json({ error: "Invalid processing mode.", code: "INVALID_MODE" }, { status: 400 });
    }

    const user = await base44.auth.me().catch(() => null);
    if (!user || String(user.role || "").toLowerCase() !== "admin") {
      return Response.json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
    }

    if (entityHook && body?.payload_too_large !== true) {
      const hookEntity = safeText(body?.data?.entidade, 120);
      const hookCommand = safeText(body?.data?.comando, 160);
      if (hookEntity === "WhatsAppWebhook" || hookCommand.startsWith("whatsapp_webhook")) {
        return Response.json({
          ok: true,
          mode,
          tenants: 0,
          internalSent: 0,
          portalSent: 0,
          results: [],
          skipped: "whatsapp_feedback_event",
        });
      }
    }

    const entities = base44.asServiceRole.entities;
    const now = deps.now?.() || new Date();
    let empresaIds: string[] = [];

    const requestedEmpresaId = safeText(body?.empresaId, 120);
    if (requestedEmpresaId) empresaIds = [requestedEmpresaId];

    if (!empresaIds.length && entityHook && body?.payload_too_large !== true) {
      const empresaId = safeText(body?.data?.empresa_id, 120);
      if (empresaId) empresaIds = [empresaId];
    }
    if (!empresaIds.length) {
      const connections = await entities.WhatsAppConnection.filter({ status: "connected", arquivado: false }, "-updated_date", 500).catch(() => []);
      empresaIds = [...new Set((Array.isArray(connections) ? connections : [])
        .filter((item: any) => item?.primary !== false && item?.notificacoes_habilitadas !== false)
        .map((item: any) => safeText(item.empresa_id, 120))
        .filter(Boolean))];
    }

    const results = [];
    for (const empresaId of empresaIds) {
      try {
        results.push(await processTenant(entities, empresaId, deps, now, mode));
      } catch (error) {
        results.push({ empresaId, error: safeText((error as Error)?.message, 500) || "notification_mirror_failed" });
      }
    }
    const summary = {
      ok: true,
      mode,
      tenants: results.length,
      internalSent: results.reduce((sum: number, item: any) => sum + Number(item.internalSent || 0), 0),
      portalSent: results.reduce((sum: number, item: any) => sum + Number(item.portalSent || 0), 0),
      results,
    };
    console.log("[processWhatsAppNotifications]", JSON.stringify(summary));
    return Response.json(summary);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
