import { beforeEach, describe, expect, it, vi } from "vitest";
import { activateContractFlow } from "./contract-activation.service";

const deps = vi.hoisted(() => ({
  getRecord: vi.fn(),
  listRelatedRecords: vi.fn(),
  command: vi.fn(),
  atualizarContrato: vi.fn(),
  drive: vi.fn(),
  financial: vi.fn(),
  createCycle: vi.fn(),
  syncClient: vi.fn(),
}));

vi.mock("@/commands/contratos/contrato.commands", () => ({ atualizarContrato: deps.atualizarContrato }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: deps }));
vi.mock("@/services/drive/drive.service", () => ({ driveService: { ensureClientStructure: deps.drive } }));
vi.mock("@/lib/nextos", () => ({
  createFinancialScheduleForContract: deps.financial,
  createCycleFlowFromContract: deps.createCycle,
  syncClientStatusById: deps.syncClient,
}));

const settings = { contractId: "contract-1", responsavelId: "owner-1" };
const client = { id: "client-1", nome: "Cliente teste", status: "ativo", tipo_pessoa: "pf", cpf: "123", cep: "65000", rua: "Rua teste", numero: "1", cidade: "São Luís", estado: "MA", email: "client@example.test" };

describe("ativação do contrato", () => {
  let contract;
  let product;
  let project;
  let failProjectOnce;
  let charge;
  let writeCharge;

  beforeEach(() => {
    vi.resetAllMocks();
    contract = { id: "contract-1", cliente_id: client.id, produto_catalogo_id: "product-1", nome_contrato: "Drone", status_contrato: "proposta", data_inicio: "2026-12-06", valor_mensal: 350 };
    product = { id: "product-1", nome_produto: "Drone Capture", categoria_produto: "projeto" };
    project = null;
    failProjectOnce = false;
    charge = null;
    writeCharge = vi.fn(() => ({ id: "charge-1", status_pagamento: "pendente" }));
    deps.getRecord.mockImplementation(async (entity) => ({ Contrato: contract, Cliente: client, Catalogo: product }[entity]));
    deps.listRelatedRecords.mockImplementation(async () => project ? [project] : []);
    deps.command.mockImplementation(async (_entity, _action, { data }) => {
      if ("arquivado" in data) throw new Error("Campo não permitido: arquivado.");
      if (failProjectOnce) { failProjectOnce = false; throw new Error("Falha transitória"); }
      project = { id: "project-1", ...data };
      return project;
    });
    deps.financial.mockImplementation(async () => {
      charge ||= writeCharge();
      return { automatic: true };
    });
    deps.atualizarContrato.mockImplementation(async (_id, data) => {
      contract = { ...contract, ...data };
      return { success: true, data: contract };
    });
  });

  it("cria projeto sem enviar o campo de arquivamento nem criar ciclo ou entregável", async () => {
    const result = await activateContractFlow(settings);
    expect(result.kind).toBe("projeto");
    expect(result.contract.status_contrato).toBe("ativo");
    expect(deps.command).toHaveBeenCalledTimes(1);
    expect(deps.command).toHaveBeenCalledWith("Projeto", "create", { data: expect.objectContaining({ contrato_id: "contract-1" }) });
    expect(deps.createCycle).not.toHaveBeenCalled();
  });

  it("retoma após falha parcial e reaproveita projeto e parcela na nova tentativa", async () => {
    failProjectOnce = true;
    await expect(activateContractFlow(settings)).rejects.toThrow("Falha transitória");
    expect(contract.status_contrato).toBe("proposta");
    charge.status_pagamento = "pago";
    const activated = await activateContractFlow(settings);
    const repeated = await activateContractFlow(settings);
    expect(repeated.operational.project.id).toBe(activated.operational.project.id);
    expect(repeated.operational.existed).toBe(true);
    expect(deps.command).toHaveBeenCalledTimes(2);
    expect(deps.atualizarContrato).toHaveBeenCalledTimes(1);
    expect(writeCharge).toHaveBeenCalledTimes(1);
    expect(charge.status_pagamento).toBe("pago");
  });

  it("mantém o ciclo para produto recorrente", async () => {
    product.categoria_produto = "recorrente";
    deps.createCycle.mockResolvedValue({ cycle: { id: "cycle-1" } });
    const result = await activateContractFlow(settings);
    expect(result.kind).toBe("ciclo");
    expect(deps.createCycle).toHaveBeenCalledTimes(1);
    expect(deps.createCycle).toHaveBeenCalledWith(expect.objectContaining({ activationHandoff: true }));
    expect(deps.atualizarContrato).toHaveBeenCalledTimes(1);
    expect(deps.command).not.toHaveBeenCalled();
  });
  it("não inicia cobrança quando natureza do valor diverge do catálogo", async () => {
    contract.tipo_valor = "mensal";
    await expect(activateContractFlow(settings)).rejects.toThrow(/natureza do valor/);
    expect(deps.financial).not.toHaveBeenCalled();
    expect(deps.command).not.toHaveBeenCalled();
  });
  it("não anuncia sucesso se o ciclo não foi confirmado", async () => {
    product.categoria_produto = "recorrente";
    deps.createCycle.mockResolvedValue({});
    await expect(activateContractFlow(settings)).rejects.toThrow(/não confirmou/);
    expect(deps.atualizarContrato).not.toHaveBeenCalled();
  });
  it("preserva ativação confirmada quando somente a sincronização do CRM falha", async () => {
    deps.syncClient.mockRejectedValueOnce(new Error("offline"));
    const result = await activateContractFlow(settings);
    expect(result.contract.status_contrato).toBe("ativo");
    expect(result.clientSyncWarning).toMatch(/CRM/);
  });
});
