import { assertEquals } from "jsr:@std/assert";
import { syncActiveClientSelectedReaders } from "../../base44/functions/processWhatsAppNotifications/handler.ts";

function memoryEntity(rows: any[]) {
  return {
    filter: async (query: Record<string, unknown>) => rows.filter((row) =>
      Object.entries(query || {}).every(([key, value]) => row?.[key] === value)),
  };
}

function setup(options: { existingAnyoneRole?: string; includeCancelled?: boolean } = {}) {
  const calls: any[] = [];
  const entities: any = {
    GoogleConnection: memoryEntity([{ id: "google-1", empresa_id: "empresa-1", status: "connected", arquivado: false }]),
    Cliente: memoryEntity([
      { id: "client-active", empresa_id: "empresa-1", nome: "Cliente Ativo", status: "ativo", arquivado: false },
      { id: "client-lead", empresa_id: "empresa-1", nome: "Lead", status: "lead", arquivado: false },
    ]),
    CicloMensal: memoryEntity([
      { id: "cycle-1", empresa_id: "empresa-1", cliente_id: "client-active", status_do_ciclo: "em_andamento", driveProjetosFolderId: "folder-1" },
      ...(options.includeCancelled
        ? [{ id: "cycle-cancel", empresa_id: "empresa-1", cliente_id: "client-active", status_do_ciclo: "cancelado", driveProjetosFolderId: "folder-cancel" }]
        : []),
      { id: "cycle-lead", empresa_id: "empresa-1", cliente_id: "client-lead", status_do_ciclo: "em_andamento", driveProjetosFolderId: "folder-lead" },
    ]),
  };

  const fetchImpl = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const method = String(init.method || "GET").toUpperCase();
    const url = String(input);
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null });
    if (method === "GET") {
      return Response.json({
        permissions: options.existingAnyoneRole
          ? [{ id: "perm-anyone", type: "anyone", role: options.existingAnyoneRole, allowFileDiscovery: false }]
          : [],
      });
    }
    return Response.json({ id: "perm-anyone" });
  };

  return {
    entities,
    calls,
    dependencies: {
      getGoogleAccess: async () => ({ accessToken: "token" } as any),
      fetchImpl: fetchImpl as typeof fetch,
    },
  };
}

Deno.test("clientes ativos recebem 03_SELECIONADOS como anyone reader sem depender de e-mail", async () => {
  const { entities, calls, dependencies } = setup();
  const result = await syncActiveClientSelectedReaders(entities, dependencies);

  assertEquals(result.activeClients, 1);
  assertEquals(result.foldersChecked, 1);
  assertEquals(result.changed, 1);
  assertEquals(result.failed, 0);

  const create = calls.find((call) => call.method === "POST");
  assertEquals(create?.body, { type: "anyone", role: "reader", allowFileDiscovery: false });
  assertEquals("emailAddress" in (create?.body || {}), false);
  assertEquals(calls.some((call) => call.url.includes("folder-lead")), false);
});

Deno.test("permissão anyone writer é rebaixada para reader e ciclo cancelado é ignorado", async () => {
  const { entities, calls, dependencies } = setup({ existingAnyoneRole: "writer", includeCancelled: true });
  const result = await syncActiveClientSelectedReaders(entities, dependencies);

  assertEquals(result.activeClients, 1);
  assertEquals(result.foldersChecked, 1);
  assertEquals(result.changed, 1);
  const patch = calls.find((call) => call.method === "PATCH");
  assertEquals(patch?.body, { role: "reader", allowFileDiscovery: false });
  assertEquals(calls.some((call) => call.url.includes("folder-cancel")), false);
});

Deno.test("pasta já liberada como anyone reader não recebe nova escrita", async () => {
  const { entities, calls, dependencies } = setup({ existingAnyoneRole: "reader" });
  const result = await syncActiveClientSelectedReaders(entities, dependencies);

  assertEquals(result.changed, 0);
  assertEquals(result.alreadyReader, 1);
  assertEquals(result.failed, 0);
  assertEquals(calls.filter((call) => ["POST", "PATCH"].includes(call.method)).length, 0);
});
