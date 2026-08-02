import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ tasks: [], create: vi.fn(), getById: vi.fn(), listByCycle: vi.fn() }));

vi.mock("@/commands/core/audited-entity-command", () => ({
  executeAuditedEntityCommand: async (_context, execute) => ({ ok: true, data: await execute() }),
}));
vi.mock("@/services/auditoria/auditoria.service", () => ({
  auditoriaService: { appendEntityEvent: vi.fn() },
  createAuditContext: () => ({ correlationId: "test" }),
  getAvailableUserEmail: vi.fn().mockResolvedValue("owner@next.test"),
  getAvailableUserIdentifier: vi.fn(),
}));
vi.mock("@/services/producao/tarefa.service", () => ({
  tarefaService: {
    listByCycle: mocks.listByCycle,
    getMany: vi.fn().mockResolvedValue([]),
    create: mocks.create,
    getById: mocks.getById,
    update: vi.fn(),
  },
}));
vi.mock("@/services/producao/production-state.service", () => ({
  attachProductionRecalculation: vi.fn(async (result) => result),
}));

import { gerarTarefasDaPeca } from "./tarefa.commands";
import { getTaskTemplatesForPiece } from "@/services/producao/peca-task.service";

const peca = { id: "peca-1", ciclo_mensal_id: "ciclo-1", cliente_id: "cliente-1", tipo_de_peca: "stories", nome_peca: "Story", prazo: "2027-04-30" };

describe("gerarTarefasDaPeca", () => {
  beforeEach(() => {
    mocks.tasks.length = 0;
    mocks.listByCycle.mockReset().mockImplementation(async () => [...mocks.tasks]);
    mocks.create.mockReset().mockImplementation(async (payload) => {
      const created = { ...payload, id: `task-${mocks.tasks.length + 1}` };
      mocks.tasks.push(created);
      return created;
    });
    mocks.getById.mockReset().mockImplementation(async (id) => mocks.tasks.find((task) => task.id === id));
  });

  it("grava peça e identificador estável e clique repetido não duplica", async () => {
    const assignmentsByType = Object.fromEntries(getTaskTemplatesForPiece(peca).map((template) => [template.tipo, `owner-${template.tipo}`]));
    const first = await gerarTarefasDaPeca({ peca, ciclo: { id: "ciclo-1" }, assignmentsByType });
    const second = await gerarTarefasDaPeca({ peca, ciclo: { id: "ciclo-1" }, assignmentsByType });

    expect(first.created).toHaveLength(getTaskTemplatesForPiece(peca).length);
    expect(second.created).toHaveLength(0);
    expect(mocks.tasks.every((task) => task.peca_conteudo_id === peca.id && task.template_tarefa_id)).toBe(true);
  });

  it("geração parcial cria somente as tarefas ausentes", async () => {
    const [existing] = getTaskTemplatesForPiece(peca);
    mocks.tasks.push({ id: "existing", peca_conteudo_id: peca.id, template_tarefa_id: existing.id, tipo: existing.tipo, titulo: existing.titulo });

    const assignmentsByType = Object.fromEntries(getTaskTemplatesForPiece(peca).map((template) => [template.tipo, `owner-${template.tipo}`]));
    const result = await gerarTarefasDaPeca({ peca, ciclo: {}, assignmentsByType });

    expect(result.created).toHaveLength(getTaskTemplatesForPiece(peca).length - 1);
    expect(result.state.status).toBe("complete");
  });
});
