import { assertEquals } from "jsr:@std/assert";
import { handleRequest } from "../../base44/functions/syncPortalDriveReaders/handler.ts";

function jsonRequest(body: any) {
  return new Request("https://example.test/functions/syncPortalDriveReaders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function setup(options: { existingAnyoneRole?: string; includeCancelled?: boolean } = {}) {
  const clients = [
    { id: "client-active", empresa_id: "empresa-1", nome: "Cliente Ativo", status: "ativo", arquivado: false },
  ];
  const cycles = [
    { id: "cycle-1", empresa_id: "empresa-1", cliente_id: "client-active", status_do_ciclo: "em_andamento", driveProjetosFolderId: "folder-1" },
    ...(options.includeCancelled ? [{ id: "cycle-cancel", empresa_id: "empresa-1", cliente_id: "client-active", status_do_ciclo: "cancelado", driveProjetosFolderId: "folder-cancel" }] : []),
  ];

  const calls: any[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, method: String(init.method || "GET").toUpperCase(), body: init.body ? JSON.parse(String(init.body)) : null });
    if (String(init.method || "GET").toUpperCase() === "GET") {
      return Response.json({
        permissions: options.existingAnyoneRole
          ? [{ id: "perm-anyone", type: "anyone", role: options.existingAnyoneRole, allowFileDiscovery: false }]
          : [],
      });
    }
    return Response.json({ id: "perm-anyone" });
  };

  const entities = {
    Cliente: {
      filter: async (query: any) => query?.status === "ativo" ? clients : [],
    },
    CicloMensal: {
      filter: async (query: any) => cycles.filter((cycle) =>
        cycle.empresa_id === query?.empresa_id && cycle.cliente_id === query?.cliente_id),
    },
  };

  const base44 = {
    auth: { me: async () => ({ id: "admin", role: "admin" }) },
    asServiceRole: { entities },
    cleanup: () => undefined,
  };

  return {
    calls,
    dependencies: {
      createClient: () => base44 as any,
      getGoogleAccess: async () => ({ accessToken: "token" } as any),
      fetchImpl: fetchImpl as typeof fetch,
      now: () => new Date("2026-11-08T21:00:00.000Z"),
    },
  };
}

Deno.test("sincroniza 03_SELECIONADOS de cliente ativo como anyone reader sem e-mail", async () => {
  const { calls, dependencies } = setup();
  const response = await handleRequest(jsonRequest({ mode: "scheduled_portal_drive_readers" }), dependencies);
  const body = await response.json();

  assertEquals(response.status, 200);
  assertEquals(body.ok, true);
  assertEquals(body.activeClients, 1);
  assertEquals(body.foldersChecked, 1);
  assertEquals(body.changed, 1);
  assertEquals(body.failed, 0);

  const create = calls.find((call) => call.method === "POST");
  assertEquals(create?.body, { type: "anyone", role: "reader", allowFileDiscovery: false });
  assertEquals("emailAddress" in (create?.body || {}), false);
});

Deno.test("rebaixa anyone writer para reader e ignora ciclo cancelado", async () => {
  const { calls, dependencies } = setup({ existingAnyoneRole: "writer", includeCancelled: true });
  const response = await handleRequest(jsonRequest({ mode: "scheduled_portal_drive_readers" }), dependencies);
  const body = await response.json();

  assertEquals(response.status, 200);
  assertEquals(body.foldersChecked, 1);
  assertEquals(body.changed, 1);
  const patch = calls.find((call) => call.method === "PATCH");
  assertEquals(patch?.body, { role: "reader", allowFileDiscovery: false });
  assertEquals(calls.some((call) => call.url.includes("folder-cancel")), false);
});

Deno.test("mantém pasta que já está como anyone reader sem nova escrita", async () => {
  const { calls, dependencies } = setup({ existingAnyoneRole: "reader" });
  const response = await handleRequest(jsonRequest({ mode: "manual_portal_drive_readers" }), dependencies);
  const body = await response.json();

  assertEquals(body.ok, true);
  assertEquals(body.changed, 0);
  assertEquals(body.alreadyReader, 1);
  assertEquals(calls.filter((call) => ["POST", "PATCH"].includes(call.method)).length, 0);
});
