import { assertEquals } from "jsr:@std/assert@1";
import { handleRequest } from "../../base44/shared/function-handlers/nextosMCPRead.ts";

function request(body: Record<string, unknown>) {
  return new Request("https://nextos.test/functions/nextosMCPRead", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer test" },
    body: JSON.stringify(body),
  });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() };
}

function delegate(resources: Record<string, unknown[]>) {
  return async (req: Request) => {
    const body = await req.json();
    if (body.operation === "get_record") {
      const rows = resources[String(body.resource)] || [];
      const record = rows.find((item: any) => item.id === body.id);
      return record ? Response.json({ record }) : Response.json({ error: "Não encontrado." }, { status: 404 });
    }
    return Response.json({
      resources: Object.fromEntries((body.resources || []).map((name: string) => [name, resources[name] || []])),
    });
  };
}

Deno.test("MCP remoto anuncia OAuth e modo somente leitura", async () => {
  const response = await result(await handleRequest(request({ operation: "health" })));
  assertEquals(response.status, 200);
  assertEquals(response.body.mode, "read_only");
  assertEquals(response.body.access, "oauth_user");
});

Deno.test("resumo MCP distingue tarefa e entregável vencidos e ignora prazo vazio", async () => {
  const response = await result(await handleRequest(
    request({ operation: "company_summary" }),
    {
      now: () => new Date("2026-09-01T12:00:00Z"),
      delegate: delegate({
        Cliente: [{ id: "c1", status: "ativo" }],
        CicloMensal: [{ id: "cy1", status_do_ciclo: "em_andamento", saude_do_ciclo: "critico" }],
        Tarefa: [
          { id: "t1", prazo: "2026-08-30", concluida: false },
          { id: "t2", prazo: "", concluida: false },
          { id: "t3", prazo: "2026-08-20", concluida: true },
        ],
        PecaConteudo: [
          { id: "p1", prazo: "2026-08-31", publicado: false, status_da_peca: "em_producao" },
          { id: "p2", prazo: "", publicado: false, status_da_peca: "em_producao" },
          { id: "p3", prazo: "2026-08-20", publicado: true, status_da_peca: "publicado" },
        ],
      }),
    },
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.tasks, { open: 2, overdue: 1 });
  assertEquals(response.body.deliverables, { pending: 2, overdue: 1 });
});

Deno.test("MCP encaminha erros de permissão do Tool Gateway", async () => {
  const response = await result(await handleRequest(
    request({ operation: "financial_summary" }),
    { delegate: async () => Response.json({ error: "Acesso negado.", code: "FORBIDDEN" }, { status: 403 }) },
  ));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "FORBIDDEN");
});

Deno.test("MCP bloqueia qualquer operação fora da lista de leitura", async () => {
  const response = await result(await handleRequest(request({ operation: "create_task" })));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "MCP_OPERATION_NOT_ALLOWED");
});
