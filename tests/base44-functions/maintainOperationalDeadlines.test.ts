import { assertEquals } from "jsr:@std/assert@1";
import { handleRequest } from "../../base44/functions/maintainOperationalDeadlines/handler.ts";

function request(body: Record<string, unknown>) {
  return new Request("https://nextos.test/functions/maintainOperationalDeadlines", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() };
}

function dependencies(user: Record<string, unknown> | null) {
  let cycleReads = 0;
  let projectReads = 0;
  const deps = {
    createClient: () => ({
      auth: { me: async () => user },
      asServiceRole: {
        entities: {
          CicloMensal: { filter: async () => { cycleReads += 1; return []; } },
          Projeto: { filter: async () => { projectReads += 1; return []; } },
        },
      },
      cleanup: () => undefined,
    }),
    now: () => new Date("2026-09-02T12:00:00Z"),
  };
  return { deps, reads: () => ({ cycleReads, projectReads }) };
}

Deno.test("manutencao de prazos rejeita chamada sem autenticacao antes do service role", async () => {
  const state = dependencies(null);
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    state.deps,
  ));
  assertEquals(response.status, 401);
  assertEquals(response.body.code, "UNAUTHENTICATED");
  assertEquals(state.reads(), { cycleReads: 0, projectReads: 0 });
});

Deno.test("manutencao de prazos rejeita usuario nao administrador", async () => {
  const state = dependencies({ id: "user-1", role: "user" });
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    state.deps,
  ));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "ADMIN_REQUIRED");
  assertEquals(state.reads(), { cycleReads: 0, projectReads: 0 });
});

Deno.test("automacao criada por administrador continua executando manutencao", async () => {
  const state = dependencies({ id: "admin-1", role: "admin" });
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    state.deps,
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.ok, true);
  assertEquals(response.body.checkedCycles, 0);
  assertEquals(response.body.checkedProjects, 0);
  assertEquals(state.reads(), { cycleReads: 1, projectReads: 1 });
});
