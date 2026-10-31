import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../base44/shared/function-handlers/nextosAuthorizedData.ts", () => ({
  handleRequest: vi.fn(),
}));

import { handleRequest } from "../../../base44/shared/function-handlers/nextosMCPRead.ts";

function makeRequest(body) {
  return new Request("https://nextos.test/functions/nextosMCPRead", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer test-user",
    },
    body: JSON.stringify(body),
  });
}

async function bodyOf(response) {
  return { status: response.status, body: await response.json() };
}

function mcpDelegate(handler = async () => Response.json({ ok: true })) {
  return async (request) => {
    const payload = await request.clone().json();
    if (payload?.operation === "get_mcp_access_context") {
      return Response.json({ mcpAllowed: true, plan: "business", empresaId: "company-1" });
    }
    return handler(request, payload);
  };
}

describe("Next OS MCP controlled gateway", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("announces OAuth controlled read/write without permanent deletion", async () => {
    const response = await bodyOf(await handleRequest(makeRequest({ operation: "health" }), { delegate: mcpDelegate() }));
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      access: "oauth_user",
      mode: "controlled_read_write",
      permanent_delete: false,
    });
  });

  it("delegates an operational write with MCP origin and command id", async () => {
    let delegatedBody;
    const response = await bodyOf(await handleRequest(
      makeRequest({
        mode: "operational",
        resource: "Tarefa",
        action: "create",
        data: { titulo: "Revisar briefing" },
        command_id: "mcp-task-001",
      }),
      {
        delegate: mcpDelegate(async (request) => {
          delegatedBody = await request.json();
          return Response.json({ record: { id: "task-1" }, auditRecorded: true });
        }),
      },
    ));

    expect(response.status).toBe(200);
    expect(delegatedBody).toMatchObject({
      operation: "command",
      origin: "mcp",
      resource: "Tarefa",
      action: "create",
      commandId: "mcp-task-001",
    });
    expect(response.body.mcp).toMatchObject({ mode: "operational", sensitive: false });
  });

  it("requires the sensitive tool for financial fields and publication", async () => {
    const financial = await bodyOf(await handleRequest(makeRequest({
      mode: "operational",
      resource: "Projeto",
      action: "update",
      id: "project-1",
      data: { valor_venda: 1200 },
      command_id: "mcp-project-001",
    }), { delegate: mcpDelegate() }));
    expect(financial.status).toBe(409);
    expect(financial.body.code).toBe("MCP_CONFIRMATION_REQUIRED");

    const publication = await bodyOf(await handleRequest(makeRequest({
      mode: "operational",
      resource: "PecaConteudo",
      action: "update",
      id: "piece-1",
      data: { status_da_peca: "publicado" },
      command_id: "mcp-piece-001",
    }), { delegate: mcpDelegate() }));
    expect(publication.status).toBe(409);
    expect(publication.body.code).toBe("MCP_CONFIRMATION_REQUIRED");
  });

  it("requires explicit confirmation before delegating sensitive writes", async () => {
    const writeHandler = vi.fn(async () => Response.json({ record: { id: "finance-1" } }));
    const delegate = mcpDelegate(writeHandler);
    const blocked = await bodyOf(await handleRequest(
      makeRequest({
        mode: "sensitive",
        resource: "Financeiro",
        action: "create",
        data: { descricao: "Receita" },
        command_id: "mcp-finance-001",
        confirmed: false,
      }),
      { delegate },
    ));

    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("MCP_CONFIRMATION_REQUIRED");
    expect(writeHandler).not.toHaveBeenCalled();

    const allowed = await bodyOf(await handleRequest(
      makeRequest({
        mode: "sensitive",
        resource: "Financeiro",
        action: "create",
        data: { descricao: "Receita" },
        command_id: "mcp-finance-002",
        confirmed: true,
      }),
      { delegate },
    ));

    expect(allowed.status).toBe(200);
    expect(writeHandler).toHaveBeenCalledTimes(1);
    expect(allowed.body.mcp).toMatchObject({ mode: "sensitive", confirmed: true });
  });

  it("never delegates permanent deletion", async () => {
    const writeHandler = vi.fn();
    const delegate = mcpDelegate(writeHandler);
    const response = await bodyOf(await handleRequest(
      makeRequest({
        mode: "sensitive",
        resource: "Contrato",
        action: "delete",
        id: "contract-1",
        data: {},
        command_id: "mcp-delete-001",
        confirmed: true,
      }),
      { delegate },
    ));

    expect(response.status).toBe(403);
    expect(response.body.code).toBe("MCP_PERMANENT_DELETE_FORBIDDEN");
    expect(writeHandler).not.toHaveBeenCalled();
  });

  it("blocks MCP for Start before exposing data or writes", async () => {
    const handler = vi.fn(async (request) => {
      const payload = await request.clone().json();
      if (payload?.operation === "get_mcp_access_context") {
        return Response.json({ error: "A integração com o ChatGPT está disponível a partir do plano Pro.", code: "MCP_PLAN_REQUIRED" }, { status: 403 });
      }
      return Response.json({ ok: true });
    });
    const response = await bodyOf(await handleRequest(makeRequest({ operation: "health" }), { delegate: handler }));
    expect(response.status).toBe(403);
    expect(response.body.code).toBe("MCP_PLAN_REQUIRED");
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
