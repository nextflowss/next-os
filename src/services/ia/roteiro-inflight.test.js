import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ profile: null }));
vi.mock("@/security/access-session", () => ({ getCurrentAccessProfile: () => state.profile }));
import roteiroInflight from "./roteiro-inflight";

beforeEach(() => { state.profile = { id: "profile-1", empresa_id: "company-1" }; });

describe("consultas simultâneas dos roteiros", () => {
  it("compartilha a mesma leitura pendente, mas consulta novamente depois", async () => {
    let release;
    const read = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    const first = roteiroInflight(["cycle", "c1"], read);
    const second = roteiroInflight(["cycle", "c1"], read);
    expect(first).toBe(second);
    await Promise.resolve();
    expect(read).toHaveBeenCalledTimes(1);
    release([{ id: "g1" }]);
    await first;
    const fresh = vi.fn().mockResolvedValue([]);
    await roteiroInflight(["cycle", "c1"], fresh);
    expect(fresh).toHaveBeenCalledTimes(1);
  });
  it("não compartilha consultas entre perfis, empresas ou ciclos", async () => {
    const read = vi.fn().mockResolvedValue([]);
    const first = roteiroInflight(["cycle", "c1"], read);
    const otherCycle = roteiroInflight(["cycle", "c2"], read);
    state.profile = { id: "profile-2", empresa_id: "company-2" };
    const otherTenant = roteiroInflight(["cycle", "c1"], read);
    expect(first).not.toBe(otherCycle);
    expect(first).not.toBe(otherTenant);
    await Promise.all([first, otherCycle, otherTenant]);
    expect(read).toHaveBeenCalledTimes(3);
  });
  it("libera a consulta após erro sem converter falha em lista vazia", async () => {
    const failed = vi.fn().mockRejectedValue(new Error("rate limited"));
    await expect(roteiroInflight(["cycle", "c1"], failed)).rejects.toThrow("rate limited");
    const retry = vi.fn().mockResolvedValue([{ id: "g1" }]);
    await expect(roteiroInflight(["cycle", "c1"], retry)).resolves.toEqual([{ id: "g1" }]);
  });
});