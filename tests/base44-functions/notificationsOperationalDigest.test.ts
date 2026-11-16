import {
  dailyTaskNotification, pieceEditingDigestNotification, eventNotification,
  canSendInternalNotificationNow,
} from "../../base44/functions/processWhatsAppNotifications/handler.ts";
import { formatNotificationBatch, sendNotificationBatch } from "../../base44/shared/whatsapp-notification-delivery.ts";
import { scanRecordingMaterials } from "../../base44/functions/manageRecordingMaterials/handler.ts";
import { encryptWhatsAppToken } from "../../base44/shared/whatsapp-uazapi.ts";

function assert(value: unknown, description = "assertion failed"): asserts value {
  if (!value) throw new Error(description);
}
function eq(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}

function lookups() {
  return {
    clients: new Map([["client-1", { id: "client-1", nome_fantasia: "Dgustar" }]]),
    cycles: new Map([["cycle-1", { id: "cycle-1", cliente_id: "client-1", prazo_do_mes: "2026-11-30" }]]),
    projects: new Map(),
    contracts: new Map(),
    tasks: new Map(),
    taskList: [],
    pieces: new Map(),
    scripts: new Map(),
  };
}

Deno.test("o resumo da tarefa usa prazo proprio e nao usa periodo comercial", () => {
  const task = {
    id: "task-1", titulo: "Agendar publicacoes", ciclo_mensal_id: "cycle-1",
    status: "pendente", prazo: "2026-11-14", responsavel_id: "editor-1",
  };
  const now = new Date("2026-11-16T08:10:00-03:00");
  const item = dailyTaskNotification(task, now, { lookups: lookups(), agenda: [] });
  assert(item);
  eq(item.summary.due, "2026-11-14");
  eq(item.summary.daysLate, 2);
  eq(item.summary.client, "Dgustar");
  assert(!item.message.includes("Período"));
  eq(dailyTaskNotification({ ...task, status: "concluida" }, now, { lookups: lookups() }), null);
  eq(dailyTaskNotification({ ...task, prazo: "2026-11-19" }, now, { lookups: lookups() }), null);
  const afterWeekend = dailyTaskNotification({ ...task, prazo: "2026-11-23" }, new Date("2026-11-20T08:10:00-03:00"), { lookups: lookups() });
  eq(afterWeekend?.summary.state, "upcoming");
});

Deno.test("resumo da edicao usa prazo da peca e ignora video publicado", () => {
  const piece = {
    id: "piece-2", nome_peca: "Reel 02", ciclo_mensal_id: "cycle-1",
    prazo_edicao: "2026-11-16", status_da_peca: "producao",
    link_brutos: "https://drive.google.com/drive/folders/video-2", responsavel_id: "editor-1",
  };
  const now = new Date("2026-11-16T08:10:00-03:00");
  const item = pieceEditingDigestNotification(piece, now, { lookups: lookups(), tasks: [] });
  eq(item?.summary.task, "Editar Reel 02");
  eq(item?.summary.due, "2026-11-16");
  eq(item?.summary.state, "today");
  eq(pieceEditingDigestNotification({ ...piece, status_da_peca: "publicado" }, now, { lookups: lookups(), tasks: [] }), null);
  eq(pieceEditingDigestNotification({ ...piece, link_brutos: "" }, now, { lookups: lookups(), tasks: [] }), null);
});

Deno.test("liberacao no domingo cria aviso por peca que so pode sair na segunda util", () => {
  const l = lookups();
  const editing = { id: "editing-1", tipo: "edicao", responsavel_id: "editor-1", responsaveis_ids: ["editor-1"] };
  l.tasks.set("editing-1", editing);
  l.pieces.set("piece-2", { id: "piece-2", nome_peca: "Reel 02", prazo_edicao: "2026-11-19" });
  const item = eventNotification({
    id: "event-sunday", entidade: "Tarefa", registro_id: "recording-1",
    comando: "recording_material_released", acao: "material_released",
    data_evento: "2026-11-15T15:00:00.000Z",
    dados_posteriores: JSON.stringify({
      editing_task_id: "editing-1", cliente_id: "client-1", ciclo_mensal_id: "cycle-1",
      peca_conteudo_id: "piece-2", material_label: "Gravação 2",
      material_folder_id: "folder-2", material_url: "https://drive.google.com/drive/folders/folder-2",
    }),
  }, l);
  assert(item);
  assert(item.message.includes("Prazo da edição: 19/11"));
  assert(!item.message.includes("Período:"));
  eq(canSendInternalNotificationNow(item, new Date("2026-11-15T10:00:00-03:00")), false);
  eq(canSendInternalNotificationNow(item, new Date("2026-11-16T08:10:00-03:00")), true);
  const text = formatNotificationBatch([item], { audience: "internal", internalOrigin: "https://nextflowss.com/os" });
  assert(text.includes("🎬 *Materiais disponíveis para edição*"));
  assert(text.includes("Gravação 2"));
  assert(text.includes("Reel 02"));
  assert(text.includes("19/11"));
});

Deno.test("varios atrasos e gravacoes ficam compactos em grupos diferentes", () => {
  const due = { category: "task" as const, client: "Dgustar", task: "Agendar publicacoes", state: "late" as const, due: "2026-11-14", daysLate: 2 };
  const one = { category: "task" as const, client: "Claudio Veiculos", task: "Editar Reel 4", state: "today" as const, due: "2026-11-16" };
  const items = [
    { key: "t-1", type: "tarefa_resumo", title: "Resumo", message: "", summary: due },
    { key: "t-2", type: "tarefa_resumo", title: "Resumo", message: "", summary: one },
  ];
  const text = formatNotificationBatch(items, { audience: "internal", internalOrigin: "https://nextflowss.com/os" });
  assert(text.includes("*1 tarefa em atraso*"));
  assert(text.includes("*1 tarefa vencem hoje*") || text.includes("*1 tarefa vence hoje*"));
  assert(!text.includes("Período:"));
  eq((text.match(/https:\/\/nextflowss.com\/os/g) || []).length, 1);
});

function entity(rows: any[]) {
  return {
    async get(id: string) { return rows.find((row) => row.id === id) || null; },
    async filter(query: any, _sort?: string, limit = 500) {
      return rows.filter((row) => Object.entries(query || {}).every(([k, v]) => row[k] === v)).slice(0, limit);
    },
    async update(id: string, data: any) {
      const row = rows.find((row) => row.id === id);
      if (!row) throw new Error("not found");
      Object.assign(row, data);
      return row;
    },
    async create(data: any) {
      const row = { id: `record-${rows.length + 1}`, ...data };
      rows.push(row);
      return row;
    },
  };
}

Deno.test("scanner encontra video de domingo, ignora arquivo antigo e nao duplica", async () => {
  const now = new Date("2026-11-16T13:30:00.000Z");
  const events: any[] = [];
  const tasks = [
    { id: "recording-1", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1", cliente_id: "client-1", tipo: "gravacao", status: "em_andamento", ordem: 5 },
    { id: "editing-1", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1", cliente_id: "client-1", tipo: "edicao", status: "pendente", ordem: 6, responsavel_id: "editor-1" },
  ];
  const pieces = [
    { id: "piece-1", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1", tipo_de_peca: "reels", ordem_da_peca: 1, status_da_peca: "producao", link_brutos: "", nome_peca: "Reel 01" },
    { id: "piece-2", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1", tipo_de_peca: "reels", ordem_da_peca: 2, status_da_peca: "producao", link_brutos: "", nome_peca: "Reel 02" },
  ];
  const entities: any = {
    Empresa: entity([{ id: "empresa-a", status: "ativa", arquivado: false }]),
    GoogleConnection: entity([{ id: "google-1", empresa_id: "empresa-a", status: "active", drive_enabled: true }]),
    CicloMensal: entity([{ id: "cycle-1", empresa_id: "empresa-a", cliente_id: "client-1", status_do_ciclo: "em_andamento", periodo_fim: "2026-11-30", driveProjetosFolderId: "selected-root", arquivado: false }]),
    Tarefa: entity(tasks), PecaConteudo: entity(pieces), EventoSistema: entity(events),
  };
  const folders = [
    { id: "folder-1", name: "Gravação 1", mimeType: "application/vnd.google-apps.folder", webViewLink: "https://drive.google.com/drive/folders/folder-1", appProperties: { nextos_recording_index: "1" } },
    { id: "folder-2", name: "Gravação 2", mimeType: "application/vnd.google-apps.folder", webViewLink: "https://drive.google.com/drive/folders/folder-2", appProperties: { nextos_recording_index: "2" } },
  ];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("selected-root")) return Response.json({ files: folders });
    if (url.includes("folder-1")) return Response.json({ files: [{ id: "video-1", name: "take.mp4", mimeType: "video/mp4", createdTime: "2026-11-15T13:00:00.000Z", size: "2056" }] });
    if (url.includes("folder-2")) return Response.json({ files: [{ id: "video-old", name: "old.mov", mimeType: "video/quicktime", createdTime: "2026-10-10T12:00:00.000Z", size: "2056" }] });
    throw new Error("unexpected drive URL");
  }) as typeof fetch;
  const options = {
    entities, fetchImpl, now,
    getGoogleAccess: async () => ({ accessToken: "drive-test-token" }),
  } as any;
  const first = await scanRecordingMaterials(options);
  eq(first.released, 1);
  eq(events.length, 1);
  eq(JSON.parse(events[0].dados_posteriores).peca_conteudo_id, "piece-1");
  eq(tasks[1].status, "em_andamento");
  eq(pieces[0].link_brutos, "https://drive.google.com/drive/folders/folder-1");
  const second = await scanRecordingMaterials(options);
  eq(second.released, 0);
  eq(events.length, 1);
});

Deno.test("resumos de duas tarefas geram uma mensagem e duas chaves entregues", async () => {
  const secret = "digest-secret";
  const encrypted = await encryptWhatsAppToken("instance-token", secret);
  const deliveries: any[] = [];
  const sent: any[] = [];
  const entities: any = {
    WhatsAppConnection: entity([{ id: "conn-1", empresa_id: "empresa-a", status: "connected", arquivado: false, primary: true, notificacoes_habilitadas: true, numero_conectado: "5598000000000", server_url: "https://uazapi.test", token_ciphertext: encrypted.ciphertext, token_iv: encrypted.iv }]),
    WhatsAppNotificationDelivery: entity(deliveries),
  };
  const items: any[] = [
    { key: "task:1", type: "tarefa_resumo", title: "Resumo", message: "", summary: { category: "task", client: "Dgustar", task: "Editar Reel 1", due: "2026-11-16", state: "today" } },
    { key: "task:2", type: "tarefa_resumo", title: "Resumo", message: "", summary: { category: "task", client: "Claudio", task: "Editar Reel 2", due: "2026-11-14", state: "late", daysLate: 2 } },
  ];
  const options = {
    entities, empresaId: "empresa-a", audience: "internal" as const, recipientId: "editor-1", phone: "5598999999999",
    groupInternal: true, items, internalOrigin: "https://nextflowss.com/os",
    envGet: (key: string) => key === "NEXTOS_WHATSAPP_TOKEN_KEY" ? secret : undefined,
    now: new Date("2026-11-16T13:30:00.000Z"),
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body || "{}")));
      return Response.json({ messageid: "msg-test" });
    }) as typeof fetch,
  };
  const first = await sendNotificationBatch(options);
  eq(first.sent, 2);
  eq(sent.length, 1);
  assert(sent[0].text.includes("*1 tarefa em atraso*"));
  const second = await sendNotificationBatch(options);
  eq(second.sent, 0);
  eq(sent.length, 1);
});
