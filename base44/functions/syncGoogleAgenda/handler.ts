import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleText } from "../../shared/google-workspace.ts";

class CalendarSyncError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

function text(value: unknown, max = 1000) {
  return String(value ?? "").trim().slice(0, max);
}

function jsonError(error: CalendarSyncError) {
  return Response.json({ error: error.message, code: error.code }, { status: error.status });
}

function eventDateTime(date: string, time: string) {
  return `${date}T${time || "09:00"}:00`;
}

function plusOneHour(time: string) {
  const [hours, minutes] = String(time || "09:00").split(":").map(Number);
  const total = ((Number.isFinite(hours) ? hours : 9) * 60 + (Number.isFinite(minutes) ? minutes : 0) + 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

async function googleJson(fetchImpl: typeof fetch, url: string, token: string, init: RequestInit = {}) {
  const response = await fetchImpl(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(12_000),
  });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const message = text((payload as any)?.error?.message, 500) || "Google Agenda indisponível no momento.";
    throw new CalendarSyncError(response.status || 502, message, "GOOGLE_CALENDAR_API_ERROR");
  }
  return payload;
}

export async function handleRequest(request: Request, deps: { fetchImpl?: typeof fetch } = {}) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new CalendarSyncError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await request.json().catch(() => ({}));
    const agendaId = text(body?.agendaId, 120);
    if (!agendaId) throw new CalendarSyncError(400, "Agendamento não informado.", "AGENDA_REQUIRED");

    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    if (!access.allowed || !access.rawProfile || !canPerform(access.rawProfile, "read", "Agenda")) {
      throw new CalendarSyncError(403, "Acesso negado.", "FORBIDDEN");
    }
    const empresaId = text(access.rawProfile.empresa_id, 120);
    const agenda = await entities.Agenda.get(agendaId).catch(() => null);
    if (!agenda || text(agenda.empresa_id, 120) !== empresaId) {
      throw new CalendarSyncError(404, "Agendamento não encontrado.", "AGENDA_NOT_FOUND");
    }

    const fetchImpl = deps.fetchImpl || fetch;
    let googleAccess;
    try {
      googleAccess = await getCompanyGoogleAccess({ entities, empresaId, fetchImpl, requireService: "calendar" });
    } catch (error) {
      if (error instanceof GoogleWorkspaceError) throw new CalendarSyncError(error.status, error.message, error.code);
      throw error;
    }
    const token = googleText(googleAccess.accessToken, 5000);
    const calendarId = googleText(googleAccess.connection?.calendar_id || "primary", 500) || "primary";
    const calendarPath = encodeURIComponent(calendarId);
    const extended = encodeURIComponent(`nextos_agenda_id=${agendaId}`);
    const listUrl = `https://www.googleapis.com/calendar/v3/calendars/${calendarPath}/events?privateExtendedProperty=${extended}&maxResults=10&showDeleted=true`;
    const existingPayload = await googleJson(fetchImpl, listUrl, token);
    const existing = Array.isArray(existingPayload?.items) ? existingPayload.items.find((item: any) => item?.status !== "cancelled") : null;

    if (agenda.status === "cancelado" || agenda.arquivado === true) {
      if (existing?.id) {
        const deleteUrl = `https://www.googleapis.com/calendar/v3/calendars/${calendarPath}/events/${encodeURIComponent(existing.id)}`;
        await googleJson(fetchImpl, deleteUrl, token, { method: "DELETE" });
      }
      return Response.json({ ok: true, action: existing?.id ? "deleted" : "noop", agendaId });
    }

    const date = text(agenda.data, 10);
    const startTime = text(agenda.hora_inicio || "09:00", 5);
    const endTime = text(agenda.hora_fim || plusOneHour(startTime), 5);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new CalendarSyncError(400, "Data do agendamento inválida.", "AGENDA_DATE_INVALID");

    const event = {
      summary: text(agenda.titulo, 300) || "Compromisso Next OS",
      description: [
        text(agenda.observacoes, 1500),
        `Next OS · ${text(agenda.tipo, 80) || "agenda"}`,
      ].filter(Boolean).join("\n\n"),
      location: text(agenda.local, 500),
      start: { dateTime: eventDateTime(date, startTime), timeZone: "America/Fortaleza" },
      end: { dateTime: eventDateTime(date, endTime), timeZone: "America/Fortaleza" },
      reminders: { useDefault: true },
      extendedProperties: { private: { nextos_agenda_id: agendaId, nextos_empresa_id: empresaId } },
    };

    const action = existing?.id ? "updated" : "created";
    const url = existing?.id
      ? `https://www.googleapis.com/calendar/v3/calendars/${calendarPath}/events/${encodeURIComponent(existing.id)}`
      : `https://www.googleapis.com/calendar/v3/calendars/${calendarPath}/events`;
    const synced = await googleJson(fetchImpl, url, token, { method: existing?.id ? "PATCH" : "POST", body: JSON.stringify(event) });
    return Response.json({ ok: true, action, agendaId, googleEventId: text(synced?.id, 200), htmlLink: text(synced?.htmlLink, 1000) });
  } catch (caught) {
    const error = caught instanceof CalendarSyncError
      ? caught
      : new CalendarSyncError(500, "Não foi possível sincronizar o Google Agenda.", "GOOGLE_CALENDAR_SYNC_FAILED");
    return jsonError(error);
  } finally {
    base44.cleanup?.();
  }
}
