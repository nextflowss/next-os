import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

vi.mock("@/services/base44/function-gateway", () => ({
  invokeNextOSBackendFunction: mocks.invoke,
}));

vi.mock("@/services/ai/aiResponse", () => ({
  unwrapBase44FunctionResponse: (value) => value,
}));

import { recordingMaterialsService } from "./recording-materials.service";

describe("recordingMaterialsService cache", () => {
  beforeEach(() => {
    recordingMaterialsService.clear();
    mocks.invoke.mockReset();
  });

  it("consulta uma vez e reaproveita o cache ao reabrir", async () => {
    mocks.invoke.mockResolvedValue({ folders: [{ id: "f1", label: "Gravação 1" }], editingTask: null });

    const first = await recordingMaterialsService.list("task-1");
    const second = await recordingMaterialsService.list("task-1");

    expect(first).toEqual(second);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(recordingMaterialsService.peek("task-1")).toEqual(first);
  });

  it("refresh força uma nova consulta somente quando solicitado", async () => {
    mocks.invoke
      .mockResolvedValueOnce({ folders: [{ id: "f1" }], editingTask: null })
      .mockResolvedValueOnce({ folders: [{ id: "f1" }, { id: "f2" }], editingTask: null });

    await recordingMaterialsService.list("task-1");
    const refreshed = await recordingMaterialsService.refresh("task-1");

    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(refreshed.folders).toHaveLength(2);
  });

  it("liberação publica a atualização para quem estiver com a tarefa aberta", async () => {
    const listener = vi.fn();
    const unsubscribe = recordingMaterialsService.subscribe("task-1", listener);
    mocks.invoke.mockResolvedValue({
      folders: [{ id: "f1", released: true }],
      editingTask: { id: "editing-1", status: "em_andamento" },
    });

    const result = await recordingMaterialsService.release("task-1", "f1");

    expect(listener).toHaveBeenCalledWith(result);
    expect(recordingMaterialsService.peek("task-1")).toEqual(result);
    unsubscribe();
  });

  it("markChanged só consulta automaticamente quando há tela observando a tarefa", async () => {
    mocks.invoke.mockResolvedValue({ folders: [{ id: "f1" }], editingTask: null });
    await recordingMaterialsService.list("task-1");
    mocks.invoke.mockClear();

    await recordingMaterialsService.markChanged("task-1");
    expect(mocks.invoke).not.toHaveBeenCalled();

    const unsubscribe = recordingMaterialsService.subscribe("task-1", () => {});
    await recordingMaterialsService.markChanged("task-1");
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
