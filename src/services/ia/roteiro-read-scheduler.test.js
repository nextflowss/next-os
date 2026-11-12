import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ profile: null }));
vi.mock("@/security/access-session", () => ({
  getCurrentAccessProfile: () => session.profile,
}));

import scheduleRoteiroRead from "./roteiro-read-scheduler";

beforeEach(() => {
  session.profile = { id: "profile-1", empresa_id: "company-1", status: "ativo" };
});

describe("fila segura de leituras do Roteiros IA", () => {
  it("executa no máximo uma leitura detalhada por vez no mesmo perfil", async () => {
    let active = 0;
    let maxActive = 0;
    const releases = [];
    const operation = vi.fn(() => new Promise((resolve) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      releases.push(() => {
        active -= 1;
        resolve([]);
      });
    }));

    const first = scheduleRoteiroRead(["conversation", "c1"], operation);
    const second = scheduleRoteiroRead(["messages", "c1"], operation);
    const third = scheduleRoteiroRead(["cycle-generations", "cycle-1"], operation);

    await Promise.resolve();
    expect(operation).toHaveBeenCalledTimes(1);
    expect(maxActive).toBe(1);

    releases.shift()();
    await Promise.resolve();
    await Promise.resolve();
    expect(operation).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);

    releases.shift()();
    await Promise.resolve();
    await Promise.resolve();
    expect(operation).toHaveBeenCalledTimes(3);
    expect(maxActive).toBe(1);

    releases.shift()();
    await Promise.all([first, second, third]);
  });

  it("compartilha a mesma leitura pendente sem duplicar chamada", async () => {
    let release;
    const operation = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    const first = scheduleRoteiroRead(["messages", "c1"], operation);
    const second = scheduleRoteiroRead(["messages", "c1"], operation);
    expect(first).toBe(second);
    await Promise.resolve();
    expect(operation).toHaveBeenCalledTimes(1);
    release([{ id: "m1" }]);
    await expect(first).resolves.toEqual([{ id: "m1" }]);
  });

  it("não mistura filas de perfis diferentes e libera a fila depois de erro", async () => {
    const failed = vi.fn().mockRejectedValueOnce(new Error("rate limited"));
    await expect(scheduleRoteiroRead(["messages", "c1"], failed)).rejects.toThrow("rate limited");

    const retry = vi.fn().mockResolvedValue([{ id: "m1" }]);
    await expect(scheduleRoteiroRead(["messages", "c1"], retry)).resolves.toEqual([{ id: "m1" }]);

    session.profile = { id: "profile-2", empresa_id: "company-2", status: "ativo" };
    const other = vi.fn().mockResolvedValue([{ id: "m2" }]);
    await expect(scheduleRoteiroRead(["messages", "c1"], other)).resolves.toEqual([{ id: "m2" }]);
  });
});
