import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

function safeText(value: unknown, max = 1000) {
  return String(value ?? "").trim().slice(0, max);
}

function parseJson(value: unknown) {
  try { return JSON.parse(String(value || "{}")); } catch { return {}; }
}

function localDateTime(date: string, time = "23:59") {
  const parsed = new Date(`${date}T${time || "23:59"}:00-03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function routeFor(entity: string) {
  if (entity === "Agenda") return "/os/tarefas?view=agenda";
  if (entity === "RoteiroGeracao") return "/os/roteiros";
  if (entity === "PecaConteudo") return "/os/pecas";
  if (entity === "Contrato" || entity === "ContratoAceiteEletronico") return "/os/contratos";
  return "/os";
}

function eventNotification(row: any) {
  const command = safeText(row?.comando, 160);
  const entity = safeText(row?.entidade, 120);
  const after = parseJson(row?.dados_posteriores);
  const when = safeText(row?.data_evento || row?.created_date, 100);
  const id = safeText(row?.registro_id, 160);
  const common = { key: `event:${safeText(row?.id || row?.correlation_id || id, 240)}`, createdAt: when, route: routeFor(entity), entity, recordId: id };

  if (command === "client_portal_approve_script") return { ...common, type: "roteiro_aprovado", title: "Roteiro aprovado pelo cliente", message: "O cliente aprovou um roteiro no Portal do Cliente.", priority: "normal" };
  if (command === "client_portal_request_script_changes") return { ...common, type: "roteiro_ajuste", title: "Ajuste solicitado em roteiro", message: safeText(after?.comentario || after?.comment || "O cliente solicitou alterações em um roteiro.", 500), priority: "alta" };
  if (command === "client_portal_approve_deliverable") return { ...common, type: "entregavel_aprovado", title: "Entregável aprovado pelo cliente", message: "O cliente aprovou um entregável no Portal do Cliente.", priority: "normal" };
  if (["client_portal_request_changes", "client_portal_request_deliverable_changes"].includes(command)) return { ...common, type: "entregavel_ajuste", title: "Ajuste solicitado em entregável", message: safeText(after?.comentario_cliente || after?.comentario || "O cliente solicitou alterações em um entregável.", 500), priority: "alta" };
  if (command === "client_portal_accept_contract") return { ...common, type: "contrato_aceito", title: "Contrato aceito pelo cliente", message: "O contrato foi aceito eletronicamente pelo Portal do Cliente.", priority: "alta" };
  if (entity === "Contrato" && String(row?.acao || "") === "update") return { ...common, type: "contrato_alterado", title: "Contrato atualizado", message: "Houve uma alteração em um contrato do Next OS.", priority: "normal" };
  return null;
}

function agendaNotification(item: any, now: Date) {
  if (!item || item.arquivado === true || item.status === "cancelado" || item.status === "realizado") return null;
  const date = safeText(item.data, 20);
  if (!date) return null;
  const target = localDateTime(date, safeText(item.hora_inicio, 10) || "23:59");
  if (!target) return null;
  const diff = target.getTime() - now.getTime();
  if (diff < -2 * 60 * 60 * 1000 || diff > 48 * 60 * 60 * 1000) return null;
  const hours = Math.max(0, Math.round(diff / 3600000));
  const isSoon = diff <= 2 * 60 * 60 * 1000;
  const label = item.tipo === "gravacao" ? "Gravação" : item.tipo === "publicacao" ? "Publicação" : item.tipo === "reuniao" ? "Reunião" : item.tipo === "visita" ? "Visita" : "Compromisso";
  return {
    key: `agenda:${safeText(item.id, 160)}:${date}:${safeText(item.hora_inicio, 10)}`,
    type: "agenda",
    title: isSoon ? `${label} em breve` : `${label} agendada`,
    message: `${safeText(item.titulo || label, 240)} · ${date}${item.hora_inicio ? ` às ${item.hora_inicio}` : ""}${hours && !isSoon ? ` · em cerca de ${hours}h` : ""}`,
    createdAt: now.toISOString(),
    route: "/os/tarefas?view=agenda",
    entity: "Agenda",
    recordId: safeText(item.id, 160),
    priority: isSoon ? "alta" : "normal",
  };
}

export async function handleRequest(request: Request) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: "Autenticação necessária." }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const operation = safeText(body?.operation, 80);
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false });
    if (!access.allowed || !access.rawProfile) return Response.json({ error: "Acesso negado." }, { status: 403 });
    const profile = access.rawProfile;
    const empresaId = safeText(profile.empresa_id, 120);
    const usuarioId = safeText(profile.id || user.id || user.email, 180);
    if (!empresaId || !usuarioId) return Response.json({ error: "Contexto de usuário inválido." }, { status: 403 });

    if (operation === "mark_read") {
      const key = safeText(body?.key, 500);
      if (!key) return Response.json({ error: "Notificação inválida." }, { status: 400 });
      const current = await entities.NotificacaoLeitura.filter({ empresa_id: empresaId, usuario_id: usuarioId, chave: key }, "-lida_em", 2).catch(() => []);
      if (!(Array.isArray(current) && current.length)) {
        await entities.NotificacaoLeitura.create({ empresa_id: empresaId, usuario_id: usuarioId, chave: key, lida_em: new Date().toISOString() });
      }
      return Response.json({ ok: true });
    }

    if (operation === "mark_all_read") {
      const keys = Array.isArray(body?.keys) ? body.keys.map((item: unknown) => safeText(item, 500)).filter(Boolean).slice(0, 100) : [];
      const timestamp = new Date().toISOString();
      const existing = await entities.NotificacaoLeitura.filter({ empresa_id: empresaId, usuario_id: usuarioId }, "-lida_em", 500).catch(() => []);
      const known = new Set((Array.isArray(existing) ? existing : []).map((item: any) => safeText(item.chave, 500)));
      for (const key of keys) {
        if (!known.has(key)) await entities.NotificacaoLeitura.create({ empresa_id: empresaId, usuario_id: usuarioId, chave: key, lida_em: timestamp });
      }
      return Response.json({ ok: true });
    }

    if (operation !== "list") return Response.json({ error: "Operação inválida." }, { status: 400 });

    const now = new Date();
    const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [events, agendaRows, reads] = await Promise.all([
      entities.EventoSistema.filter({ empresa_id: empresaId }, "-data_evento", 250).catch(() => []),
      entities.Agenda.filter({ empresa_id: empresaId }, "data", 500).catch(() => []),
      entities.NotificacaoLeitura.filter({ empresa_id: empresaId, usuario_id: usuarioId }, "-lida_em", 500).catch(() => []),
    ]);

    const role = normalizeRole(profile.papel);
    const eventItems = (Array.isArray(events) ? events : [])
      .filter((row: any) => safeText(row.data_evento || row.created_date, 100) >= since)
      .map(eventNotification)
      .filter(Boolean);

    const agendaItems = (Array.isArray(agendaRows) ? agendaRows : [])
      .filter((item: any) => role === "admin" || !item.responsavel_id || String(item.responsavel_id) === usuarioId || String(item.responsavel_id) === String(user.id || ""))
      .map((item: any) => agendaNotification(item, now))
      .filter(Boolean);

    const readKeys = new Set((Array.isArray(reads) ? reads : []).map((item: any) => safeText(item.chave, 500)));
    const items = [...agendaItems, ...eventItems]
      .filter((item: any, index: number, all: any[]) => all.findIndex((candidate: any) => candidate.key === item.key) === index)
      .map((item: any) => ({ ...item, read: readKeys.has(item.key) }))
      .sort((a: any, b: any) => {
        const priority = { alta: 2, normal: 1 };
        const diff = (priority[b.priority as keyof typeof priority] || 0) - (priority[a.priority as keyof typeof priority] || 0);
        return diff || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      })
      .slice(0, 60);

    return Response.json({ items, unreadCount: items.filter((item: any) => !item.read).length });
  } catch {
    return Response.json({ error: "Não foi possível carregar as notificações." }, { status: 500 });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) { return handleRequest(request); }
