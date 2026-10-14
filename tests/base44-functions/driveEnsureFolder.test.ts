import { ensureFolder } from "../../base44/functions/createClientDriveFolder/handler.ts";

function assert(ok: unknown, message = "Falha no teste"): asserts ok { if (!ok) throw new Error(message); }
function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Esperado ${JSON.stringify(expected)}, recebido ${JSON.stringify(actual)}`);
}

function setup({ name = "04_ENTREGAVEIS", properties = { nextos_folder_role: "cycle_deliverables" } } = {}) {
  const known = { id: "folder-1", name, mimeType: "application/vnd.google-apps.folder",
    parents: ["month-1"], appProperties: { ...properties } };
  const calls: string[] = [];
  const fetch: typeof globalThis.fetch = async (request: any, init: any = {}) => {
    const method = init.method || "GET";
    calls.push(method);
    const path = new URL(String(request)).pathname;
    if (method === "GET" && path.endsWith("/files/folder-1")) return Response.json(known);
    if (method === "PATCH" && path.endsWith("/files/folder-1")) {
      Object.assign(known, JSON.parse(String(init.body)));
      return Response.json(known);
    }
    throw new Error("Requisição inesperada");
  };
  return { known, calls, fetch };
}

Deno.test("sincronização de pasta já correta evita PATCH redundante no Google", async () => {
  const s = setup();
  const result = await ensureFolder({
    name: "04_ENTREGAVEIS", parentId: "month-1", knownFolderId: "folder-1",
    appProperties: { nextos_folder_role: "cycle_deliverables" },
    accessToken: "test-token", fetchImpl: s.fetch,
  });
  equal(result.folder.id, "folder-1");
  equal(result.alreadyExisted, true);
  equal(s.calls, ["GET"]);
});

Deno.test("metadados antigos sao corrigidos sem criar outra pasta", async () => {
  const s = setup({ name: "ENTREGAVEIS", properties: { nextos_folder_role: "cycle_deliverables" } });
  const result = await ensureFolder({
    name: "04_ENTREGAVEIS", parentId: "month-1", knownFolderId: "folder-1",
    appProperties: { nextos_folder_role: "cycle_deliverables" },
    accessToken: "test-token", fetchImpl: s.fetch,
  });
  equal(result.folder.id, "folder-1");
  equal(result.folder.name, "04_ENTREGAVEIS");
  equal(s.calls, ["GET", "PATCH"]);
});

Deno.test("pasta conhecida com hierarquia errada nao pode ser reutilizada", async () => {
  const s = setup();
  s.known.parents = ["other-month"];
  const fetch: typeof globalThis.fetch = async (request: any, init: any = {}) => {
    const url = new URL(String(request));
    if (url.pathname.endsWith("/files/folder-1")) return s.fetch(request, init);
    if (url.pathname.endsWith("/files") && (init.method || "GET") === "GET") return Response.json({ files: [] });
    if (url.pathname.endsWith("/files") && init.method === "POST") return Response.json({ id: "new-folder", name: "04_ENTREGAVEIS" });
    throw new Error("Requisição inesperada");
  };
  const result = await ensureFolder({
    name: "04_ENTREGAVEIS", parentId: "month-1", knownFolderId: "folder-1",
    appProperties: { nextos_folder_role: "cycle_deliverables" },
    accessToken: "test-token", fetchImpl: fetch,
  });
  assert(result.folder.id !== "folder-1", "Pasta de outro mês foi reutilizada");
  equal(result.alreadyExisted, false);
});
