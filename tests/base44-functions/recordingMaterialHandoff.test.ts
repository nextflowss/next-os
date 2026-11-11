import { eventNotification } from "../../base44/functions/processWhatsAppNotifications/handler.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
function assert(value: unknown, message = "Assertion failed"): asserts value { if (!value) throw new Error(message); }

function lookups() {
  const recording = {
    id: "recording-1", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1", cliente_id: "client-1",
    tipo: "gravacao", titulo: "Gravar e selecionar materiais", status: "em_andamento",
    responsavel_id: "videomaker-1", ordem: 5,
  };
  const editing = {
    id: "editing-1", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1", cliente_id: "client-1",
    tipo: "edicao", titulo: "Editar materiais", status: "em_andamento",
    responsavel_id: "editor-1", responsaveis_ids: ["editor-1"], ordem: 6,
  };
  const cycle = { id: "cycle-1", empresa_id: "empresa-a", cliente_id: "client-1", mes_referencia: "2026-11" };
  const client = { id: "client-1", empresa_id: "empresa-a", nome_fantasia: "Cliente Teste" };
  return {
    recording, editing,
    maps: {
      tasks: new Map([[recording.id, recording], [editing.id, editing]]),
      taskList: [recording, editing],
      cycles: new Map([[cycle.id, cycle]]),
      clients: new Map([[client.id, client]]),
      contracts: new Map(),
      projects: new Map(),
      pieces: new Map(),
      scripts: new Map(),
    },
  };
}

Deno.test("liberacao de uma pasta de gravacao notifica somente o editor com o link da pasta", () => {
  const { maps } = lookups();
  const item = eventNotification({
    id: "event-1",
    entidade: "Tarefa",
    registro_id: "recording-1",
    acao: "material_released",
    comando: "recording_material_released",
    data_evento: "2026-11-11T13:30:00.000Z",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify({
      ciclo_mensal_id: "cycle-1",
      cliente_id: "client-1",
      editing_task_id: "editing-1",
      material_label: "Gravação 1",
      material_url: "https://drive.google.com/drive/folders/folder-1",
    }),
  }, maps);

  assert(item, "A liberação precisa gerar uma notificação.");
  equal(item.ownerIds, ["editor-1"]);
  equal(item.type, "entregavel_material_edicao");
  equal(item.title, "Novo material para edição");
  equal(item.route, "/os/tarefas?tarefa=editing-1");
  assert(String(item.message).includes("Cliente: Cliente Teste"));
  assert(String(item.message).includes("Gravação 1"));
  assert(String(item.message).includes("https://drive.google.com/drive/folders/folder-1"));
});

Deno.test("concluir a tarefa de gravacao nao repete o handoff de material para o editor", () => {
  const { maps, recording } = lookups();
  const item = eventNotification({
    id: "event-2",
    entidade: "Tarefa",
    registro_id: recording.id,
    acao: "update",
    comando: "ConcluirTarefa",
    data_evento: "2026-11-11T13:35:00.000Z",
    dados_anteriores: JSON.stringify({ status: "em_andamento" }),
    dados_posteriores: JSON.stringify({ status: "concluida" }),
  }, maps);
  equal(item, null);
});
