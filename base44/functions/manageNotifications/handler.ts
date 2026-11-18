import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canAccessModule, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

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

function formatDateShort(value: unknown) {
  const date = safeText(value, 20).slice(0, 10);
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}` : date;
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

function itemTitle(value: unknown, fallback: string) {
  return safeText(value, 180) || fallback;
}

function eventModule(entity: string, command: string) {
  if (entity === "RoteiroGeracao" || command.includes("script")) return "roteiros_ia";
  if (entity === "PecaConteudo" || command.includes("deliverable") || command === "UploadArquivoNoDrive" || command.startsWith("social_publication")) return "pecas";
  if (entity === "Cliente") return "clientes";
  if (entity === "Contrato" || entity === "ContratoAceiteEletronico" || command.includes("contract")) return "contratos";
  if (entity === "Financeiro") return "financeiro";
  if (entity === "Tarefa" || entity === "Agenda") return "tarefas";
  return "";
}

function responsibleIds(item: any) {
  return [...new Set([
    ...(Array.isArray(item?.responsaveis_ids) ? item.responsaveis_ids : []),
    item?.responsavel_id,
  ].map((value) => safeText(value, 160)).filter(Boolean))];
}

// Alerta apenas o supervisor: se ha videos aprovados e vencidos, mas o
// espelho nao registra envios ha mais de 24h, pode haver bloqueio de execucao.
// E um diagnostico de risco, nao uma afirmacao de saldo insuficiente.
export function notificationMirrorHealthItem(profile: any, pieces: any[], deliveries: any[] | null, now: Date) {
  if (profile?.whatsapp_supervisor_geral !== true
      || profile?.whatsapp_notificacoes_habilitadas !== true
      || !Array.isArray(deliveries)) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
  const recentEnough = now.getTime() - 6 * 60 * 60 * 1000;
  const overdue = (Array.isArray(pieces) ? pieces : []).filter((piece: any) => {
    const due = safeText(piece?.data_publicacao_prevista || piece?.prazo, 20);
    const updatedAt = Date.parse(safeText(piece?.updated_date || piece?.created_date, 100));
    return piece?.arquivado !== true
      && piece?.status_da_peca === "aprovado"
      && piece?.publicado !== true && !piece?.data_publicacao_real
      && ["reels", "video_curto", "storytelling", "video_institucional", "criativo_campanha"].includes(String(piece?.tipo_de_peca || ""))
      && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today
      && Number.isFinite(updatedAt) && updatedAt <= recentEnough;
  });
  if (!overdue.length) return null;
  const lastSent = deliveries.filter((entry: any) => entry?.status === "sent")
    .map((entry: any) => Date.parse(safeText(entry?.sent_at || entry?.created_date, 100)))
    .filter(Number.isFinite).sort((a: number, b: number) => b - a)[0] || 0;
  if (lastSent && now.getTime() - lastSent < 24 * 60 * 60 * 1000) return null;
  return {
    key: `health:whatsapp-mirror-stalled:${today}`,
    type: "integracao_alerta",
    title: "Verificar notificações do WhatsApp",
    message: `Há ${overdue.length} vídeo(s) aprovados e vencidos, mas nenhum envio interno recente foi confirmado. Confira os créditos de execução do Base44 e a saúde das automações de notificações.`,
    priority: "alta",
    createdAt: now.toISOString(),
    route: "/os/configuracoes",
    requiredModule: "configuracoes",
    ownerIds: [safeText(profile?.id, 160)],
  };
}

function canReceiveItem(profile: any, role: string, item: any) {
  if (role === "admin") return true;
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

function agendaClientLine(item: any, lookups: any) {
  const cycle = item?.ciclo_mensal_id ? lookups?.cycles?.get?.(String(item.ciclo_mensal_id)) : null;
  const clientId = safeText(item?.cliente_id || cycle?.cliente_id, 160);
  const client = clientId ? lookups?.clients?.get?.(clientId) : null;
  const clientName = safeText(client?.nome_fantasia || client?.nome || client?.razao_social, 180);
  return clientName ? `Cliente: ${clientName}` : "";
}

function agendaNotification(item: any, now: Date, lookups: any = null) {
  if (!item || item.arquivado === true || item.status === "cancelado" || item.status === "realizado") return null;
  const date = safeText(item.data, 20);
  const time = safeText(item.hora_inicio, 10);
  if (!date) return null;
  const target = localDateTime(date, time || "23:59");
  if (!target) return null;
  const diff = target.getTime() - now.getTime();

  if (safeText(item.tipo, 80) === "gravacao" && time) {
    let stage = "";
    let title = "";
    if (diff > 0 && diff <= 2 * 60 * 60 * 1000) { stage = "two_hours"; title = "Gravação em 2 horas"; }
    else if (diff > 2 * 60 * 60 * 1000 && diff <= 24 * 60 * 60 * 1000) { stage = "day_before"; title = "Gravação amanhã"; }
    else return null;
    return {
      key: `agenda:${safeText(item.id, 160)}:${date}:${time}:${stage}`,
      type: "agenda_gravacao",
      title,
      message: [agendaClientLine(item, lookups), `Data: ${formatDateShort(date)} às ${time}`].filter(Boolean).join("\n"),
      createdAt: now.toISOString(),
      route: `/os/tarefas?view=agenda&agenda=${encode(item.id)}`,
      entity: "Agenda",
      recordId: safeText(item.id, 160),
      priority: "alta",
      requiredModule: "tarefas",
      ownerIds: [item.responsavel_id],
    };
  }

  if (diff < -2 * 60 * 60 * 1000 || diff > 48 * 60 * 60 * 1000) return null;
  const hours = Math.max(0, Math.round(diff / 3600000));
  const isSoon = diff <= 2 * 60 * 60 * 1000;
  const label = item.tipo === "publicacao" ? "Publicação" : item.tipo === "reuniao" ? "Reunião" : item.tipo === "visita" ? "Visita" : "Compromisso";
  return {
    key: `agenda:${safeText(item.id, 160)}:${date}:${time}`,
    type: "agenda",
    title: isSoon ? `${label} em breve` : `${label} agendada`,
    message: `${safeText(item.titulo || label, 240)} · ${date}${time ? ` às ${time}` : ""}${hours && !isSoon ? ` · em cerca de ${hours}h` : ""}`,
    createdAt: now.toISOString(),
    route: `/os/tarefas?view=agenda&agenda=${encode(item.id)}`,
    entity: "Agenda",
    recordId: safeText(item.id, 160),
    priority: isSoon ? "alta" : "normal",
    requiredModule: "tarefas",
    ownerIds: [item.responsavel_id],
  };
}

function financeStage(due: string, now: Date) {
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
  return { key: `late${stageDay}`, title: stageDay === 1 ? "Cobrança em atraso" : "Cobrança continua em atraso", daysLate };
}

function financeNotification(item: any, now: Date) {
  if (!item || item.arquivado === true || item.natureza !== "conta_receber" || ["pago", "cancelado"].includes(String(item.status_pagamento || ""))) return null;
  const due = safeText(item.data_vencimento, 20);
  if (!due) return null;
  const reminder = financeStage(due, now);
  if (!reminder) return null;
  const late = reminder.daysLate > 0 ? ` · ${reminder.daysLate} ${reminder.daysLate === 1 ? "dia" : "dias"} em atraso` : "";
  return {
    key: `finance:${safeText(item.id, 160)}:${due}:${reminder.key}`,
    type: "financeiro",
    title: reminder.title,
    message: `${safeText(item.registro_financeiro || item.descricao || "Conta a receber", 220)} · vencimento ${due}${late}`,
    createdAt: now.toISOString(),
    route: "/os/financeiro/receber",
    entity: "Financeiro",
    recordId: safeText(item.id, 160),
    priority: "alta",
    requiredModule: "financeiro",
    ownerIds: [],
    fallbackRole: "financeiro",
  };
}

function taskStage(due: string, now: Date) {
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
  return { key: `late${stageDay}`, title: stageDay === 1 ? "Tarefa atrasada" : "Tarefa continua atrasada", daysLate };
}

function hasFutureRecordingAgenda(item: any, now: Date, agendaRows: any[]) {
  if (safeText(item?.tipo, 80) !== "gravacao") return false;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
  const taskId = safeText(item?.id, 120);
  const cycleId = safeText(item?.ciclo_mensal_id, 120);
  return (Array.isArray(agendaRows) ? agendaRows : []).some((agenda: any) => {
    if (!agenda || agenda.arquivado === true || agenda.status === "cancelado" || agenda.status === "realizado" || agenda.tipo !== "gravacao") return false;
    const date = safeText(agenda.data, 20);
    if (!date || date < today) return false;
    const agendaTaskId = safeText(agenda.tarefa_id, 120);
    if (agendaTaskId) return agendaTaskId === taskId;
    return Boolean(cycleId && safeText(agenda.ciclo_mensal_id, 120) === cycleId);
  });
}

function taskNotification(item: any, now: Date, agendaRows: any[] = []) {
  if (!item || item.arquivado === true || item.concluida === true || ["concluida", "cancelada"].includes(String(item.status || ""))) return null;
  const due = safeText(item.prazo, 20);
  if (!due) return null;
  if (safeText(item.tipo, 80) === "gravacao" && hasFutureRecordingAgenda(item, now, agendaRows)) return null;
  const reminder = taskStage(due, now);
  if (!reminder) return null;
  const late = reminder.daysLate > 0 ? ` · ${reminder.daysLate} ${reminder.daysLate === 1 ? "dia" : "dias"} em atraso` : "";
  return {
    key: `task:${safeText(item.id, 160)}:${due}:${reminder.key}`,
    type: "tarefa",
    title: reminder.title,
    message: `${safeText(item.titulo || "Tarefa", 260)}${late}`,
    createdAt: now.toISOString(),
    route: `/os/tarefas?tarefa=${encode(item.id)}`,
    entity: "Tarefa",
    recordId: safeText(item.id, 160),
    priority: reminder.daysLate > 0 || ["alta", "urgente"].includes(String(item.prioridade || "")) ? "alta" : "normal",
    requiredModule: "tarefas",
    ownerIds: [...(Array.isArray(item.responsaveis_ids) ? item.responsaveis_ids : []), item.responsavel_id],
  };
}

function eventNotification(row: any, lookups: any) {
  const command = safeText(row?.comando, 160);
  const entity = safeText(row?.entidade, 120);
  const before = parseJson(row?.dados_anteriores);
  const after = parseJson(row?.dados_posteriores);
  const when = safeText(row?.data_evento || row?.created_date, 100);
  const id = safeText(row?.registro_id, 160);
  const piece = lookups.pieces.get(id) || lookups.pieces.get(safeText(row?.causation_id, 160)) || null;
  const generation = entity === "RoteiroGeracao" ? lookups.scripts.get(id) : null;
  const contractId = safeText(after?.contrato_id || before?.contrato_id || (entity === "Contrato" ? id : ""), 160);
  const contract = contractId ? (lookups.contracts.get(contractId) || (entity === "Contrato" ? { ...before, ...after } : null)) : null;
  const cycleId = safeText(after?.ciclo_mensal_id || before?.ciclo_mensal_id || piece?.ciclo_mensal_id || generation?.ciclo_mensal_id || (entity === "CicloMensal" ? id : ""), 160);
  const cycle = lookups.cycles.get(cycleId) || null;
  const clientId = safeText(after?.cliente_id || before?.cliente_id || piece?.cliente_id || generation?.cliente_id || contract?.cliente_id || cycle?.cliente_id || (entity === "Cliente" ? id : ""), 160);
  const client = lookups.clients.get(clientId) || (entity === "Cliente" ? { ...before, ...after } : null);
  const clientName = safeText(client?.nome_fantasia || client?.nome || client?.razao_social, 180);
  const label = itemTitle(after?.item_title || piece?.tema_titulo || piece?.nome_peca, entity === "RoteiroGeracao" ? "Roteiros" : "Entregável");
  const common = {
    key: `event:${safeText(row?.id || row?.correlation_id || id, 240)}`,
    createdAt: when,
    entity,
    recordId: id,
    requiredModule: eventModule(entity, command),
    ownerIds: [],
  };

  if (piece?.responsavel_id) common.ownerIds = [piece.responsavel_id];
  else if (generation?.nextos_owner_user_id) common.ownerIds = [generation.nextos_owner_user_id];
  else if (entity === "Cliente" && client?.responsavel_interno_id) common.ownerIds = [client.responsavel_interno_id];
  else if (contract?.responsavel_id) common.ownerIds = [contract.responsavel_id];
  else if (entity === "Contrato" && client?.responsavel_interno_id) common.ownerIds = [client.responsavel_interno_id];
  else if (cycle?.responsavel_id) common.ownerIds = [cycle.responsavel_id];

  if (entity === "Cliente") {
    const current = { ...before, ...client, ...after };
    const ownerIds = [current?.responsavel_interno_id].filter(Boolean);
    if ((String(row?.acao || "") === "create" || command === "nextos_create_Cliente") && String(current?.status || "lead") === "lead") {
      return { ...common, ownerIds, fallbackRole: "comercial", type: "comercial_lead_novo", title: "Novo lead", message: clientName || safeText(current?.nome || "Novo lead", 180), priority: "alta", route: `/os/clientes?cliente=${encode(id)}`, requiredModule: "clientes" };
    }
    if (safeText(before?.responsavel_interno_id, 160) !== safeText(current?.responsavel_interno_id, 160) && ownerIds.length) {
      return { ...common, ownerIds, fallbackRole: "comercial", type: "comercial_lead_atribuido", title: "Lead atribuído", message: clientName || safeText(current?.nome || "Cliente", 180), priority: "alta", route: `/os/clientes?cliente=${encode(id)}`, requiredModule: "clientes" };
    }
  }

  if (entity === "Agenda") {
    const current = { ...before, ...after };
    const owners = [current?.responsavel_id].filter(Boolean);
    const created = String(row?.acao || "") === "create" || command === "nextos_create_Agenda";
    const rescheduled = !created && String(current?.status || "") !== "cancelado"
      && (safeText(before?.data, 20) !== safeText(after?.data, 20) || safeText(before?.hora_inicio, 20) !== safeText(after?.hora_inicio, 20));
    if ((created || rescheduled) && String(current?.tipo || "") === "gravacao") {
      const agendaMessage = [
        clientName ? `Cliente: ${clientName}` : "",
        `Data: ${formatDateShort(current?.data)}${current?.hora_inicio ? ` às ${current.hora_inicio}` : ""}`,
      ].filter(Boolean).join("\n");
      return { ...common, ownerIds: owners, type: "agenda_gravacao", title: rescheduled ? "Gravação reagendada" : "Nova gravação agendada", message: agendaMessage, priority: rescheduled ? "alta" : "normal", route: `/os/tarefas?view=agenda&agenda=${encode(id)}`, requiredModule: "tarefas" };
    }
  }

  if (entity === "CicloMensal") {
    const current = { ...before, ...cycle, ...after };
    const owners = responsibleIds(current);
    const cycleName = safeText(current?.nome_ciclo || current?.mes_referencia || "Ciclo", 220);
    const route = `/os/ciclos?ciclo=${encode(id)}`;
    if (String(before?.saude_do_ciclo || "") !== "critico" && String(current?.saude_do_ciclo || "") === "critico") {
      return { ...common, ownerIds: owners, type: "ciclo_critico", title: "Ciclo em estado crítico", message: `${cycleName}${clientName ? ` · ${clientName}` : ""}`, priority: "alta", route, requiredModule: "ciclos" };
    }
    if (String(before?.status_do_ciclo || "") !== "em_andamento" && String(current?.status_do_ciclo || "") === "em_andamento") {
      return { ...common, ownerIds: owners, type: "ciclo_iniciado", title: "Ciclo iniciado", message: `${cycleName}${clientName ? ` · ${clientName}` : ""}`, priority: "normal", route, requiredModule: "ciclos" };
    }
    if (String(before?.status_do_ciclo || "") !== "concluido" && String(current?.status_do_ciclo || "") === "concluido") {
      return { ...common, ownerIds: owners, type: "ciclo_concluido", title: "Ciclo concluído", message: `${cycleName}${clientName ? ` · ${clientName}` : ""}`, priority: "normal", route, requiredModule: "ciclos" };
    }
  }

  if (command === "client_portal_approve_script") return { ...common, type: "roteiro_aprovado", title: `Roteiro aprovado${clientName ? ` · ${clientName}` : ""}`, message: label, priority: "normal", route: `/os/roteiros?ciclo=${encode(cycleId)}` };
  if (command === "client_portal_request_script_changes") return { ...common, type: "roteiro_ajuste", title: `Ajuste solicitado em roteiro${clientName ? ` · ${clientName}` : ""}`, message: safeText(after?.comentario || "O cliente solicitou alterações no roteiro.", 500), priority: "alta", route: `/os/roteiros?ciclo=${encode(cycleId)}` };
  if (command === "client_portal_approve_deliverable") return { ...common, type: "entregavel_aprovado", title: `${label} aprovado${clientName ? ` · ${clientName}` : ""}`, message: "O cliente aprovou o entregável.", priority: "normal", route: pieceRoute(piece || { id, ciclo_mensal_id: cycleId }, cycleId) };
  if (["client_portal_request_changes", "client_portal_request_deliverable_changes"].includes(command)) return { ...common, type: "entregavel_ajuste", title: `Ajuste solicitado em ${label}${clientName ? ` · ${clientName}` : ""}`, message: safeText(after?.comentario_cliente || after?.comentario || "O cliente solicitou alterações no entregável.", 500), priority: "alta", route: pieceRoute(piece || { id, ciclo_mensal_id: cycleId }, cycleId) };
  if (command === "client_portal_accept_contract") {
    const acceptedContractId = safeText(after?.contrato_id, 160);
    const acceptedContract = lookups.contracts.get(acceptedContractId) || null;
    const ownerIds = acceptedContract?.responsavel_id ? [acceptedContract.responsavel_id] : [client?.responsavel_interno_id].filter(Boolean);
    return { ...common, type: "comercial_contrato_aceito", title: `Contrato aceito${clientName ? ` · ${clientName}` : ""}`, message: itemTitle(after?.item_title || after?.numero_contrato, "Contrato aceito eletronicamente pelo Portal do Cliente."), priority: "alta", route: acceptedContractId ? `/os/contratos?contrato=${encode(acceptedContractId)}` : "/os/contratos", requiredModule: "contratos", ownerIds, fallbackRole: "comercial" };
  }
  if (entity === "Contrato" && String(row?.acao || "") === "update") {
    const current = { ...before, ...contract, ...after };
    if (String(before?.status_contrato || "") !== "ativo" && String(current?.status_contrato || "") === "ativo") {
      const ownerIds = current?.responsavel_id ? [current.responsavel_id] : [client?.responsavel_interno_id].filter(Boolean);
      return { ...common, type: "comercial_contrato_ativado", title: `Contrato ativado${clientName ? ` · ${clientName}` : ""}`, message: itemTitle(current?.nome_contrato, "Contrato"), priority: "alta", route: `/os/contratos?contrato=${encode(id)}`, requiredModule: "contratos", ownerIds, fallbackRole: "comercial" };
    }
  }
  if (command === "social_publication_published") {
    const publicationPiece = lookups.pieces.get(safeText(row?.causation_id, 160)) || piece;
    return { ...common, type: "publicacao", title: `Conteúdo publicado${clientName ? ` · ${clientName}` : ""}`, message: itemTitle(publicationPiece?.tema_titulo || publicationPiece?.nome_peca, "Publicação concluída"), priority: "normal", route: pieceRoute(publicationPiece, publicationPiece?.ciclo_mensal_id), requiredModule: "pecas" };
  }
  return null;
}

export async function handleRequest(request: Request) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: "Autenticação necessária." }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const operation = safeText(body?.operation, 80);
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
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
    const [events, agendaRows, reads, clients, contracts, cycles, pieces, scripts, tasks, finance, deliveryRows] = await Promise.all([
      entities.EventoSistema.filter({ empresa_id: empresaId }, "-data_evento", 350).catch(() => []),
      entities.Agenda.filter({ empresa_id: empresaId }, "data", 500).catch(() => []),
      entities.NotificacaoLeitura.filter({ empresa_id: empresaId, usuario_id: usuarioId }, "-lida_em", 500).catch(() => []),
      entities.Cliente.filter({ empresa_id: empresaId }, "-created_date", 500).catch(() => []),
      entities.Contrato?.filter ? entities.Contrato.filter({ empresa_id: empresaId }, "-updated_date", 500).catch(() => []) : Promise.resolve([]),
      entities.CicloMensal.filter({ empresa_id: empresaId }, "-mes_referencia", 500).catch(() => []),
      entities.PecaConteudo.filter({ empresa_id: empresaId }, "-created_date", 800).catch(() => []),
      entities.RoteiroGeracao.filter({ empresa_id: empresaId }, "-gerado_em", 500).catch(() => []),
      entities.Tarefa.filter({ empresa_id: empresaId }, "prazo", 800).catch(() => []),
      entities.Financeiro.filter({ empresa_id: empresaId }, "data_vencimento", 800).catch(() => []),
      profile.whatsapp_supervisor_geral === true
        ? entities.WhatsAppNotificationDelivery.filter(
          { empresa_id: empresaId, audience: "internal", status: "sent" }, "-sent_at", 1,
        ).catch(() => null)
        : Promise.resolve([]),
    ]);

    const lookups = {
      clients: new Map((Array.isArray(clients) ? clients : []).map((item: any) => [String(item.id), item])),
      contracts: new Map((Array.isArray(contracts) ? contracts : []).map((item: any) => [String(item.id), item])),
      cycles: new Map((Array.isArray(cycles) ? cycles : []).map((item: any) => [String(item.id), item])),
      pieces: new Map((Array.isArray(pieces) ? pieces : []).map((item: any) => [String(item.id), item])),
      scripts: new Map((Array.isArray(scripts) ? scripts : []).map((item: any) => [String(item.id), item])),
    };

    const role = normalizeRole(profile.papel);
    const eventItems = (Array.isArray(events) ? events : [])
      .filter((row: any) => safeText(row.data_evento || row.created_date, 100) >= since)
      .map((row: any) => eventNotification(row, lookups))
      .filter(Boolean);

    const agendaItems = canAccessModule(profile, "tarefas")
      ? (Array.isArray(agendaRows) ? agendaRows : []).map((item: any) => agendaNotification(item, now, lookups)).filter(Boolean)
      : [];
    const taskItems = canAccessModule(profile, "tarefas")
      ? (Array.isArray(tasks) ? tasks : []).map((item: any) => taskNotification(item, now, Array.isArray(agendaRows) ? agendaRows : [])).filter(Boolean)
      : [];
    const financeItems = canAccessModule(profile, "financeiro")
      ? (Array.isArray(finance) ? finance : []).map((item: any) => financeNotification(item, now)).filter(Boolean)
      : [];

    const healthWarning = notificationMirrorHealthItem(profile, pieces, deliveryRows, now);
    const readKeys = new Set((Array.isArray(reads) ? reads : []).map((item: any) => safeText(item.chave, 500)));
    const items = [...(healthWarning ? [healthWarning] : []), ...agendaItems, ...taskItems, ...financeItems, ...eventItems]
      .filter((item: any) => !item.requiredModule || canAccessModule(profile, item.requiredModule))
      .filter((item: any) => canReceiveItem(profile, role, item))
      .filter((item: any, index: number, all: any[]) => all.findIndex((candidate: any) => candidate.key === item.key) === index)
      .map((item: any) => ({ ...item, read: readKeys.has(item.key), ownerIds: undefined, requiredModule: undefined, fallbackRole: undefined }))
      .sort((a: any, b: any) => {
        const priority = { alta: 2, normal: 1 };
        const diff = (priority[b.priority as keyof typeof priority] || 0) - (priority[a.priority as keyof typeof priority] || 0);
        return diff || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      })
      .slice(0, 80);

    return Response.json({ items, unreadCount: items.filter((item: any) => !item.read).length });
  } catch {
    return Response.json({ error: "Não foi possível carregar as notificações." }, { status: 500 });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) { return handleRequest(request); }
