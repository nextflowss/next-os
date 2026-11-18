import {
  canSendInternalNotificationNow,
  eventNotification,
  isApprovedVideoPendingPublication,
  publicationPendingNotification,
  publicationTaskForPiece,
} from "../../base44/functions/processWhatsAppNotifications/handler.ts";
import { formatNotificationBatch } from "../../base44/shared/whatsapp-notification-delivery.ts";
import { notificationMirrorHealthItem } from "../../base44/functions/manageNotifications/handler.ts";

function assert(value: unknown, message = "assertion failed"): asserts value {
  if (!value) throw new Error(message);
}
function eq(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const piece = {
  id: "video-top-fit-01",
  empresa_id: "tenant-next",
  cliente_id: "client-top-fit",
  ciclo_mensal_id: "cycle-nov",
  nome_peca: "Reel 01",
  tema_titulo: "Voce e nosso convidado especial",
  tipo_de_peca: "reels",
  status_da_peca: "aprovado",
  publicado: false,
  data_publicacao_real: null,
  data_publicacao_prevista: "",
  prazo: "2026-11-07",
  responsavel_id: "editor-joao",
  arquivado: false,
};

const publishTask = {
  id: "task-publication",
  empresa_id: "tenant-next",
  cliente_id: "client-top-fit",
  ciclo_mensal_id: "cycle-nov",
  tipo: "publicacao",
  titulo: "Agendar publicacoes",
  status: "pendente",
  prazo: "2026-11-07",
  responsavel_id: "responsavel-jacob",
  responsaveis_ids: ["responsavel-jacob"],
  arquivado: false,
};

function data(tasks: any[] = [publishTask], events: any[] = []) {
  const cycle = { id: "cycle-nov", empresa_id: "tenant-next", cliente_id: "client-top-fit", responsavel_id: "cycle-manager" };
  return {
    tasks,
    events,
    pieces: [piece],
    lookups: {
      clients: new Map([["client-top-fit", { id: "client-top-fit", nome_fantasia: "Top Fit Academia" }]]),
      cycles: new Map([["cycle-nov", cycle]]),
      contracts: new Map(),
      projects: new Map(),
      pieces: new Map([[piece.id, piece]]),
      tasks: new Map(tasks.map((task) => [task.id, task])),
      scripts: new Map(),
      weeklyPlans: new Map(),
      taskList: tasks,
    },
  };
}

function approvalEvent(date = "2026-11-18T02:13:11.121Z") {
  return {
    id: "event-approved",
    entidade: "PecaConteudo",
    registro_id: piece.id,
    acao: "update",
    comando: "client_portal_approve_deliverable",
    data_evento: date,
    dados_anteriores: JSON.stringify({ status_da_peca: "aguardando_aprovacao" }),
    dados_posteriores: JSON.stringify({
      status_da_peca: "aprovado",
      origem: "portal_cliente",
      cliente_id: piece.cliente_id,
      ciclo_mensal_id: piece.ciclo_mensal_id,
      item_title: piece.tema_titulo,
    }),
  };
}

Deno.test("aprovacao de video chega ao responsavel pela publicacao sem retirar o editor", () => {
  const approved = eventNotification(approvalEvent(), data().lookups);
  assert(approved);
  assert(approved.ownerIds.includes("responsavel-jacob"), "publicador nao recebeu o handoff");
  assert(approved.ownerIds.includes("editor-joao"), "editor perdeu a notificacao anterior");
  eq(approved.priority, "alta");
  eq(approved.requiredModule, ""); // Acesso a Tarefas, sem obrigar modulo Pecas
  assert(approved.message.includes("Top Fit Academia"));
  assert(approved.message.includes("Prazo de publicação: 07/11"));
  assert(approved.message.includes("Próxima ação: publicar"));
  assert(!approved.message.includes("Período:"));
  const formatted = formatNotificationBatch([approved], { audience: "internal", internalOrigin: "https://nextflowss.com/os" });
  assert(formatted.includes("Aprovação"));
  assert(formatted.includes("07/11"));
});

Deno.test("preferir responsavel especifico da peca e isolar outros ciclos ou empresas", () => {
  const otherTenant = { ...publishTask, id: "wrong-tenant", empresa_id: "another-tenant", peca_conteudo_id: piece.id, responsavel_id: "intruder" };
  const otherCycle = { ...publishTask, id: "wrong-cycle", ciclo_mensal_id: "other-cycle", peca_conteudo_id: piece.id, responsavel_id: "intruder-2" };
  const taskForPiece = { ...publishTask, id: "specific", peca_conteudo_id: piece.id, status: "concluida", concluida: true, responsavel_id: "specific-publisher" };
  const found = publicationTaskForPiece(piece, [otherTenant, otherCycle, publishTask, taskForPiece]);
  eq(found?.id, "specific");
  eq(publicationTaskForPiece(piece, [otherTenant, otherCycle]), null);
});

Deno.test("cobranca de video aprovado atrasado usa prazo individual e responsabilidade de publicacao", () => {
  const now = new Date("2026-11-18T11:10:00.000Z");
  const first = publicationPendingNotification(piece, now, data());
  assert(first);
  eq(first.key, "publication-daily:piece:video-top-fit-01:2026-11-18:2026-11-07");
  eq(first.ownerIds, ["responsavel-jacob"]);
  eq(first.priority, "alta");
  eq(first.requiredModule, "tarefas");
  assert(first.route.includes("task-publication"));
  assert(first.message.includes("Top Fit Academia"));
  assert(first.message.includes("Atraso: 11 dias"));
  assert(first.message.includes("Sua ação: publicar ou reagendar"));
  assert(!first.message.includes("Período:"));
  const again = publicationPendingNotification(piece, new Date("2026-11-18T16:00:00Z"), data());
  eq(again?.key, first.key); // Cada rodada de 5 minutos nao cria nova mensagem
  const nextDay = publicationPendingNotification(piece, new Date("2026-11-19T11:10:00Z"), data());
  assert(nextDay && nextDay.key !== first.key, "cobranca deve continuar nos proximos dias uteis");
});

Deno.test("aprovacao no fim do dia evita mensagem dupla na primeira abertura", () => {
  const now = new Date("2026-11-18T11:10:00.000Z");
  eq(publicationPendingNotification(piece, now, data([publishTask], [approvalEvent()])), null);
  const event = eventNotification(approvalEvent(), data().lookups);
  assert(event, "aprovacao continua no espelho por evento");
  eq(canSendInternalNotificationNow(event, new Date("2026-11-17T23:13:00-03:00")), false);
  eq(canSendInternalNotificationNow(event, now), true);
});

Deno.test("nao cobrar video publicado, cancelado, arquivado ou ainda nao aprovado", () => {
  const now = new Date("2026-11-18T11:10:00Z");
  for (const patch of [
    { publicado: true },
    { status_da_peca: "publicado" },
    { data_publicacao_real: "2026-11-17" },
    { status_da_peca: "cancelado" },
    { status_da_peca: "aguardando_aprovacao" },
    { arquivado: true },
  ]) {
    const changed = { ...piece, ...patch };
    eq(isApprovedVideoPendingPublication(changed), false);
    eq(publicationPendingNotification(changed, now, data()), null);
  }
  eq(eventNotification(approvalEvent(), { ...data().lookups, pieces: new Map([[piece.id, { ...piece, publicado: true }]]) }), null);
});

Deno.test("aprovado antecipadamente espera proximidade do vencimento e nao invade feriado", () => {
  const early = { ...piece, prazo: "2026-11-25" };
  eq(publicationPendingNotification(early, new Date("2026-11-18T11:10:00Z"), data()), null);
  const nextWorkday = { ...piece, prazo: "2026-11-19" };
  assert(publicationPendingNotification(nextWorkday, new Date("2026-11-18T11:10:00Z"), data()));
  eq(canSendInternalNotificationNow({ type: "publicacao_pendente" }, new Date("2026-11-15T11:10:00Z")), false);
});

Deno.test("sinal de espelho parado aparece so ao supervisor quando ha atraso e nenhum envio recente", () => {
  const now = new Date("2026-11-18T14:00:00.000Z");
  const profile = { id: "supervisor-jacob", whatsapp_supervisor_geral: true, whatsapp_notificacoes_habilitadas: true };
  const approved = { ...piece, updated_date: "2026-11-17T00:28:06.230Z" };
  const oldDelivery = [{ status: "sent", sent_at: "2026-11-16T19:06:30.017Z" }];
  const warning = notificationMirrorHealthItem(profile, [approved], oldDelivery, now);
  assert(warning);
  eq(warning.type, "integracao_alerta");
  eq(warning.priority, "alta");
  assert(warning.message.includes("créditos de execução do Base44"));
  eq(notificationMirrorHealthItem({ ...profile, whatsapp_supervisor_geral: false }, [approved], oldDelivery, now), null);
  eq(notificationMirrorHealthItem(profile, [approved], null, now), null); // Falha na leitura nao vira "parado"
  eq(notificationMirrorHealthItem(profile, [{ ...approved, publicado: true }], oldDelivery, now), null);
  eq(notificationMirrorHealthItem(profile, [{ ...approved, updated_date: "2026-11-18T12:00:00Z" }], oldDelivery, now), null);
  eq(notificationMirrorHealthItem(profile, [approved], [{ status: "sent", sent_at: "2026-11-18T12:00:00Z" }], now), null);
});
