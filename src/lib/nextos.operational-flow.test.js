import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRecord: vi.fn(),
  listRelatedRecords: vi.fn(),
  reconcileContractFinancialSchedule: vi.fn(),
  atualizarCiclo: vi.fn(),
  criarCiclo: vi.fn(),
  atualizarCliente: vi.fn(),
  atualizarContrato: vi.fn(),
  atualizarRegistroFinanceiro: vi.fn(),
  criarRegistroFinanceiro: vi.fn(),
  criarTarefa: vi.fn(),
  criarPeca: vi.fn(),
  recalculateCycleGraph: vi.fn(),
  ensureClientStructure: vi.fn(),
}));

vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: {
    getRecord: (...args) => mocks.getRecord(...args),
    listRelatedRecords: (...args) => mocks.listRelatedRecords(...args),
    reconcileContractFinancialSchedule: (...args) => mocks.reconcileContractFinancialSchedule(...args),
  },
}));
vi.mock("@/commands/catalogo/catalogo.commands", () => ({
  arquivarProdutoOferta: vi.fn(), atualizarProdutoOferta: vi.fn(), criarProdutoOferta: vi.fn(),
}));
vi.mock("@/commands/ciclos/ciclo.commands", () => ({
  atualizarCiclo: (...args) => mocks.atualizarCiclo(...args),
  criarCiclo: (...args) => mocks.criarCiclo(...args),
}));
vi.mock("@/commands/clientes/cliente.commands", () => ({
  atualizarCliente: (...args) => mocks.atualizarCliente(...args),
}));
vi.mock("@/commands/contratos/contrato.commands", () => ({
  atualizarContrato: (...args) => mocks.atualizarContrato(...args),
}));
vi.mock("@/commands/financeiro/financeiro.commands", () => ({
  atualizarRegistroFinanceiro: (...args) => mocks.atualizarRegistroFinanceiro(...args),
  criarRegistroFinanceiro: (...args) => mocks.criarRegistroFinanceiro(...args),
}));
vi.mock("@/commands/producao/peca.commands", () => ({ arquivarPeca: vi.fn(), criarPeca: (...args) => mocks.criarPeca(...args) }));
vi.mock("@/commands/producao/tarefa.commands", () => ({ arquivarTarefa: vi.fn(), criarTarefa: (...args) => mocks.criarTarefa(...args) }));
vi.mock("@/services/drive/drive.service", () => ({
  driveService: { ensureClientStructure: (...args) => mocks.ensureClientStructure(...args) },
}));
vi.mock("@/services/producao/production-state.service", () => ({
  productionStateService: { recalculateCycleGraph: (...args) => mocks.recalculateCycleGraph(...args) },
}));

import { createCycleFlowFromContract, createFinancialScheduleForContract, inferClientStatusFromContracts } from "./nextos";

describe("abertura operacional de ciclo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const contract = {
      id: "contract-1",
      cliente_id: "client-1",
      produto_catalogo_id: "product-1",
      nome_contrato: "Contrato",
      status_contrato: "ativo",
      tipo_valor: "mensal",
    };
    const client = { id: "client-1", nome: "Cliente" };
    const product = { id: "product-1", nome_produto: "Plano", qtd_videos: 4 };
    const cycle = {
      id: "cycle-1",
      contrato_id: "contract-1",
      cliente_id: "client-1",
      produto_id: "product-1",
      mes_referencia: "2027-01",
      responsavel_id: "access-1",
    };
    mocks.getRecord.mockImplementation(async (resource) => ({
      Contrato: contract,
      Cliente: client,
      Catalogo: product,
      CicloMensal: cycle,
    })[resource] || null);
    mocks.listRelatedRecords.mockImplementation(async (resource) => ({
      CicloMensal: [cycle],
      Contrato: [{ ...contract, status_contrato: "ativo" }],
      Tarefa: [{ id: "task-1", ciclo_mensal_id: cycle.id }],
      PecaConteudo: [{ id: "piece-1", ciclo_mensal_id: cycle.id }],
    })[resource] || []);
    mocks.atualizarCiclo.mockImplementation(async (_id, patch) => ({
      success: true,
      data: { ...cycle, ...patch },
    }));
    mocks.atualizarContrato.mockImplementation(async (_id, patch) => ({
      success: true,
      data: { ...contract, ...patch },
    }));
    mocks.atualizarCliente.mockImplementation(async (_id, patch) => ({
      success: true,
      data: { ...client, ...patch },
    }));
    mocks.recalculateCycleGraph.mockResolvedValue({ ok: true });
    mocks.ensureClientStructure.mockResolvedValue({ ciclo: cycle });
  });

  it("nao toca Financeiro nem status do Cliente para perfil de producao", async () => {
    await expect(createCycleFlowFromContract({
      contractId: "contract-1",
      monthRef: "2027-01",
      operationalOnly: true,
      responsavelId: "access-1",
    })).resolves.toMatchObject({ cycle: { id: "cycle-1" }, existed: true });

    expect(mocks.listRelatedRecords).not.toHaveBeenCalledWith(
      "Financeiro", expect.any(String), expect.any(String), expect.any(String),
    );
    expect(mocks.atualizarRegistroFinanceiro).not.toHaveBeenCalled();
    expect(mocks.criarRegistroFinanceiro).not.toHaveBeenCalled();
    expect(mocks.atualizarCliente).not.toHaveBeenCalled();
    expect(mocks.atualizarContrato).not.toHaveBeenCalled();
    expect(mocks.recalculateCycleGraph).toHaveBeenCalledWith("cycle-1", expect.any(Object));
  });

  it("criar ou atualizar ciclo não gera tarefas, peças ou cobrança automaticamente", async () => {
    await expect(createCycleFlowFromContract({
      contractId: "contract-1",
      monthRef: "2027-01",
      operationalOnly: false,
      responsavelId: "access-1",
    })).resolves.toMatchObject({ cycle: { id: "cycle-1" }, existed: true });

    expect(mocks.criarTarefa).not.toHaveBeenCalled();
    expect(mocks.criarPeca).not.toHaveBeenCalled();
    expect(mocks.atualizarRegistroFinanceiro).not.toHaveBeenCalled();
    expect(mocks.criarRegistroFinanceiro).not.toHaveBeenCalled();
    expect(mocks.atualizarContrato).not.toHaveBeenCalled();
  });

  it("impede ativação implícita e ciclo avulso sem escrever", async () => {
    const get = mocks.getRecord.getMockImplementation();
    mocks.getRecord.mockImplementation(async (...args) => args[0] === "Contrato" ? { ...await get(...args), status_contrato: "proposta" } : get(...args));
    await expect(createCycleFlowFromContract({contractId:"contract-1",monthRef:"2027-01"})).rejects.toThrow(/Ative o contrato/);
    expect(mocks.atualizarCiclo).not.toHaveBeenCalled();
    mocks.getRecord.mockImplementation(async (...args) => args[0] === "Contrato" ? { ...await get(...args), tipo_valor:"total" } : get(...args));
    await expect(createCycleFlowFromContract({contractId:"contract-1",monthRef:"2027-01"})).rejects.toThrow(/avulso/);
    expect(mocks.criarCiclo).not.toHaveBeenCalled();
  });

  it("não altera cronograma inválido durante ativação e ignora contrato arquivado no CRM", async () => {
    const result = await createFinancialScheduleForContract({contract:{id:"c"},requireAutomatic:true});
    expect(result.automatic).toBe(false);
    expect(mocks.reconcileContractFinancialSchedule).not.toHaveBeenCalled();
    expect(inferClientStatusFromContracts([{status_contrato:"ativo",arquivado:true},{status_contrato:"encerrado"}])).toBe("encerrado");
  });

  it("salva inicio e fim reais sem confundir com prazo limite, preservando tarefas e financeiro", async () => {
    const result = await createCycleFlowFromContract({
      contractId: "contract-1", startDate: "2027-01-12", endDate: "2027-02-10",
      dueDate: "2027-02-14", operationalOnly: true,
      responsavelId: "access-1", prepareDrive: false,
    });
    expect(result.existed).toBe(true);
    // syncCycleMetrics devolve um snapshot legado no mock; a persistencia
    // precisa ser validada pelos dados submetidos ao command autorizado.
    expect(result.cycle.id).toBe("cycle-1");
    expect(mocks.atualizarCiclo).toHaveBeenCalledWith("cycle-1", expect.objectContaining({
      periodo_inicio: "2027-01-12", periodo_fim: "2027-02-10",
      prazo_do_mes: "2027-02-14",
    }), expect.any(Object));
    expect(mocks.criarTarefa).not.toHaveBeenCalled();
    expect(mocks.criarPeca).not.toHaveBeenCalled();
    expect(mocks.criarRegistroFinanceiro).not.toHaveBeenCalled();
  });

  it("não sobrescreve outro período do mesmo mês sem confirmação explícita", async () => {
    const previousList = mocks.listRelatedRecords.getMockImplementation();
    mocks.listRelatedRecords.mockImplementation(async (resource, ...args) => resource === "CicloMensal"
      ? [{ id: "cycle-1", contrato_id: "contract-1", mes_referencia: "2027-01",
          periodo_inicio: "2027-01-01", periodo_fim: "2027-01-31", responsavel_id: "access-1" }]
      : previousList(resource, ...args));
    const payload = {
      contractId: "contract-1", startDate: "2027-01-12", endDate: "2027-02-10",
      dueDate: "2027-02-14", operationalOnly: true, responsavelId: "access-1",
      prepareDrive: false,
    };
    await expect(createCycleFlowFromContract(payload)).rejects.toThrow(/Já existe um ciclo/);
    expect(mocks.atualizarCiclo).not.toHaveBeenCalled();
    await expect(createCycleFlowFromContract({ ...payload, allowPeriodOverwrite: true }))
      .resolves.toMatchObject({ existed: true });
    expect(mocks.atualizarCiclo).toHaveBeenCalledTimes(1);
  });

  it("permite concluir a criação do ciclo sem aguardar a estrutura do Drive", async () => {
    await expect(createCycleFlowFromContract({
      contractId: "contract-1",
      monthRef: "2027-01",
      operationalOnly: true,
      responsavelId: "access-1",
      prepareDrive: false,
    })).resolves.toMatchObject({ cycle: { id: "cycle-1" }, driveDeferred: true });

    expect(mocks.ensureClientStructure).not.toHaveBeenCalled();
  });
});
