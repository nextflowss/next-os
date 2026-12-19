import { beforeEach, describe, expect, it, vi } from "vitest";
import { authorizedDataService } from "@/services/access/access.service";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/api/base44Client", () => ({
  base44: {
    functions: {
      invoke: (...args) => mocks.invoke(...args),
      fetch: (...args) => mocks.fetch(...args),
    },
  },
}));

function missingFunction(name) {
  return Object.assign(new Error(`Function ${name} not found in SDK. Make sure the function is deployed.`), {
    response: { status: 404, data: { code: "FUNCTION_NOT_FOUND" } },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invoke.mockImplementation((name) => Promise.reject(missingFunction(name)));
});

describe("dados autorizados pela ponte de compatibilidade", () => {
  it("busca os sete recursos de tarefas com uma só autorização", async () => {
    const resources = ["Tarefa", "Cliente", "CicloMensal", "Projeto", "PecaConteudo", "RoteiroGeracao", "Agenda"];
    mocks.fetch.mockImplementation(async () => Response.json({ resources: Object.fromEntries(resources.map((name) => [name, []])), errors: {} }));
    await Promise.all(resources.map((resource) => authorizedDataService.listResource(resource)));
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
  it("isola uma falha auxiliar sem rejeitar os entregáveis do mesmo lote", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({
      resources: { PecaConteudo: [{ id: "piece-1" }] },
      errors: { Cliente: { status: 403, code: "FORBIDDEN", message: "Acesso negado." } },
    }));
    const results = await Promise.allSettled([
      authorizedDataService.listResource("PecaConteudo"),
      authorizedDataService.listResource("Cliente"),
    ]);
    expect(results[0]).toEqual({ status: "fulfilled", value: [{ id: "piece-1" }] });
    expect(results[1].status).toBe("rejected");
    expect(results[1].reason.status).toBe(403);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it("reutiliza leituras idênticas sem misturar ordenações diferentes", async () => {
    mocks.fetch.mockResolvedValue(Response.json({ resources: { Cliente: [] } }));
    mocks.fetch.mockImplementation(async () => Response.json({ resources: { Cliente: [] } }));
    await Promise.all([
      authorizedDataService.listResource("Cliente"),
      authorizedDataService.listResource("Cliente"),
      authorizedDataService.listResource("Cliente", "nome"),
    ]);
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
  });
  it("agrupa leituras simultâneas de recursos em uma única chamada", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({
      resources: {
        Cliente: [{ id: "cliente-1", nome: "Cliente" }],
        CicloMensal: [{ id: "ciclo-1", nome_ciclo: "Agosto" }],
        Tarefa: [{ id: "tarefa-1", titulo: "Editar" }],
      },
    }));

    const [clientes, ciclos, tarefas] = await Promise.all([
      authorizedDataService.listResource("Cliente"),
      authorizedDataService.listResource("CicloMensal"),
      authorizedDataService.listResource("Tarefa", "ordem"),
    ]);

    expect(clientes).toHaveLength(1);
    expect(ciclos).toHaveLength(1);
    expect(tarefas).toHaveLength(1);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAuthorizedData", {
      operation: "list_resources",
      resources: ["Cliente", "CicloMensal", "Tarefa"],
      sort: { Cliente: "-created_date", CicloMensal: "-created_date", Tarefa: "ordem" },
      allow_partial: true,
    });
  });

  it("agrupa dados do mesmo ciclo sem misturar cache ou historico global", async () => {
    mocks.fetch.mockImplementation(async (_fn, options) => {
      const payload = JSON.parse(options.body);
      const isScoped = Boolean(payload.filters);
      return Response.json({ resources: Object.fromEntries(payload.resources.map((resource) =>
        [resource, [{ id: isScoped ? "scope-1" : "global-1" }]])) });
    });
    const [tasks, pieces, scripts, allTasks] = await Promise.all([
      authorizedDataService.listResourceForCycle("Tarefa", "cycle-1", "ordem"),
      authorizedDataService.listResourceForCycle("PecaConteudo", "cycle-1"),
      authorizedDataService.listResourceForCycle("RoteiroGeracao", "cycle-1"),
      authorizedDataService.listResource("Tarefa", "ordem"),
    ]);
    expect(tasks[0].id).toBe("scope-1");
    expect(pieces[0].id).toBe("scope-1");
    expect(scripts[0].id).toBe("scope-1");
    expect(allTasks[0].id).toBe("global-1");
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAuthorizedData", expect.objectContaining({
      resources: ["Tarefa", "PecaConteudo", "RoteiroGeracao"],
      filters: {
        Tarefa: { ciclo_mensal_id: "cycle-1" },
        PecaConteudo: { ciclo_mensal_id: "cycle-1" },
        RoteiroGeracao: { ciclo_mensal_id: "cycle-1" },
      },
    }));
  });

  it("entrega list_resources ao dashboard pelo host registrado", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({
      resources: { Cliente: [{ id: "cliente-1", nome: "Cliente Exato" }] },
    }));

    await expect(authorizedDataService.listResources(["Cliente"]))
      .resolves.toEqual({ Cliente: [{ id: "cliente-1", nome: "Cliente Exato" }] });
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAuthorizedData", {
      operation: "list_resources", resources: ["Cliente"], sort: {},
    });
    expect(mocks.fetch).toHaveBeenCalledWith(
      "createClientDriveFolder",
      expect.objectContaining({
        body: JSON.stringify({
          operation: "list_resources",
          resources: ["Cliente"],
          sort: {},
          __nextos_function: "nextosAuthorizedData",
        }),
      }),
    );
  });

  it("compartilha leituras do mesmo recurso entre pagina de Ciclos, Tarefas e hooks", async () => {
    mocks.fetch.mockImplementation(async () => Response.json({
      resources: {
        CicloMensal: [{ id: "ciclo-1" }],
        Tarefa: [{ id: "tarefa-1" }],
        Cliente: [{ id: "cliente-1" }],
      },
      errors: {},
    }));
    const [partial, hookCycles, hookTasks] = await Promise.all([
      authorizedDataService.listResourcesPartial(["CicloMensal", "Tarefa", "Cliente"], { Tarefa: "ordem" }),
      authorizedDataService.listResource("CicloMensal"),
      authorizedDataService.listResource("Tarefa", "ordem"),
    ]);
    expect(partial.resources.CicloMensal).toHaveLength(1);
    expect(partial.resources.Tarefa).toHaveLength(1);
    expect(hookCycles).toEqual(partial.resources.CicloMensal);
    expect(hookTasks).toEqual(partial.resources.Tarefa);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAuthorizedData", expect.objectContaining({
      operation: "list_resources",
      resources: ["CicloMensal", "Tarefa", "Cliente"],
      allow_partial: true,
    }));
  });

  it("mantém ciclos confirmados quando outras consultas falham, sem transformar falha em []", async () => {
    mocks.fetch.mockImplementation(async () => Response.json({
      resources: { CicloMensal: [{ id: "ciclo-preservado" }], Tarefa: [] },
      errors: { PecaConteudo: { status: 429, code: "DATA_READ_RATE_LIMITED", message: "Muitas consultas simultâneas." } },
    }));
    const { resources, errors } = await authorizedDataService.listResourcesPartial(["CicloMensal", "Tarefa", "PecaConteudo"]);
    expect(resources.CicloMensal).toEqual([{ id: "ciclo-preservado" }]);
    expect(resources.Tarefa).toEqual([]);
    expect(resources.PecaConteudo).toBeUndefined();
    expect(errors.PecaConteudo).toMatchObject({ status: 429, retryHandled: true });
  });

  it("isola a conversa opcional de Ciclos sem converter a falha nativa em lista vazia", async () => {
    const seen = [];
    mocks.fetch.mockImplementation(async (_name, options) => {
      const { resources } = JSON.parse(options.body);
      seen.push(resources);
      if (resources.includes("ConversaIA")) {
        return Response.json({ code: "NATIVE_RESOURCE_NOT_AVAILABLE" }, { status: 400 });
      }
      return Response.json({
        resources: { Catalogo: [], PecaConteudo: [{ id: "piece-1" }] },
        errors: { Contrato: { status: 403, code: "FORBIDDEN", message: "Acesso negado." } },
      });
    });
    const result = await Promise.allSettled([
      authorizedDataService.listResource("Catalogo"),
      authorizedDataService.listResource("Contrato"),
      authorizedDataService.listResource("PecaConteudo"),
      authorizedDataService.listResource("ConversaIA", "-data_ultima_interacao", { isolated: true }),
    ]);
    expect(seen).toEqual(expect.arrayContaining([["Catalogo", "Contrato", "PecaConteudo"], ["ConversaIA"]]));
    expect(seen).toHaveLength(2);
    expect(result[0]).toEqual({ status: "fulfilled", value: [] });
    expect(result[1]).toMatchObject({ status: "rejected", reason: { status: 403, code: "FORBIDDEN" } });
    expect(result[2]).toEqual({ status: "fulfilled", value: [{ id: "piece-1" }] });
    expect(result[3]).toMatchObject({ status: "rejected", reason: { status: 400, code: "NATIVE_RESOURCE_NOT_AVAILABLE" } });
  });

  it("detecta resultado omitido pelo backend sem afirmar que o recurso está vazio", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ resources: { Tarefa: [] } }));
    const { resources, errors } = await authorizedDataService.listResourcesPartial(["Tarefa", "CicloMensal"]);
    expect(resources.Tarefa).toEqual([]);
    expect(resources.CicloMensal).toBeUndefined();
    expect(errors.CicloMensal).toMatchObject({ status: 503, code: "INVALID_DATA_RESPONSE" });
  });

  it("encaminha apontamentos de horas pelo backend autorizado", async () => {
    mocks.fetch
      .mockResolvedValueOnce(Response.json({ records: [{ id: "time-1", duracao_minutos: 90 }], scope: { limit: 1000, potentiallyTruncated: false } }))
      .mockResolvedValueOnce(Response.json({ record: { id: "time-2", duracao_minutos: 60 } }))
      .mockResolvedValueOnce(Response.json({ record: { id: "time-2", arquivado: true } }));

    await expect(authorizedDataService.listTimeEntries({ taskId: "task-1", month: "2027-01" }))
      .resolves.toEqual({
        records: [{ id: "time-1", duracao_minutos: 90 }],
        scope: { limit: 1000, potentiallyTruncated: false },
      });
    await expect(authorizedDataService.saveTimeEntry({
      data: {
        tarefa_id: "task-1",
        data_referencia: "2027-01-10",
        inicio_em: "2027-01-10T12:00:00.000Z",
        fim_em: "2027-01-10T13:00:00.000Z",
        observacao: "",
      },
      commandId: "time-entry-client-test-0001",
    })).resolves.toMatchObject({ id: "time-2" });
    await expect(authorizedDataService.archiveTimeEntry("time-2")).resolves.toMatchObject({ id: "time-2", arquivado: true });

    const payloads = mocks.fetch.mock.calls.map(([, options]) => JSON.parse(options.body));
    expect(payloads[0]).toMatchObject({ operation: "list_time_entries", taskId: "task-1", month: "2027-01" });
    expect(payloads[1]).toMatchObject({ operation: "save_time_entry", commandId: "time-entry-client-test-0001" });
    expect(payloads[2]).toMatchObject({ operation: "archive_time_entry", id: "time-2" });
  });

  it("encaminha leituras relacionadas e identidade juridica pelo mesmo host", async () => {
    mocks.fetch
      .mockResolvedValueOnce(Response.json({ records: [{ id: "task-1" }] }))
      .mockResolvedValueOnce(Response.json({
        companyIdentity: { nome_fantasia: "Next Teste", cpf_cnpj: "00.000.000/0001-00" },
      }));

    await expect(authorizedDataService.listRelatedRecords("Tarefa", "ciclo_mensal_id", "cycle-1"))
      .resolves.toEqual([{ id: "task-1" }]);
    await expect(authorizedDataService.getProposalCompanyIdentity())
      .resolves.toEqual({ nome_fantasia: "Next Teste", cpf_cnpj: "00.000.000/0001-00" });

    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(mocks.fetch).toHaveBeenNthCalledWith(
      1,
      "createClientDriveFolder",
      expect.objectContaining({
        body: JSON.stringify({
          operation: "list_related_records",
          resource: "Tarefa",
          field: "ciclo_mensal_id",
          value: "cycle-1",
          sort: "-created_date",
          __nextos_function: "nextosAuthorizedData",
        }),
      }),
    );
    expect(mocks.fetch).toHaveBeenNthCalledWith(
      2,
      "createClientDriveFolder",
      expect.objectContaining({
        body: JSON.stringify({
          operation: "get_proposal_company_identity",
          __nextos_function: "nextosAuthorizedData",
        }),
      }),
    );
  });
});