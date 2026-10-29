import { describe, expect, it } from "vitest";
import {
  inferClientStatusFromContracts,
  resolveClientStatusAfterContractSync,
} from "@/lib/nextos";

describe("sincronização do status do cliente", () => {
  it("preserva cliente ativo quando o único contrato ainda está em proposta", () => {
    expect(resolveClientStatusAfterContractSync("ativo", [
      { status_contrato: "proposta" },
    ])).toBe("ativo");
  });

  it("preserva cliente ativo quando ainda não existe contrato", () => {
    expect(resolveClientStatusAfterContractSync("ativo", [])).toBe("ativo");
  });

  it("mantém lead como lead enquanto só existem propostas", () => {
    expect(resolveClientStatusAfterContractSync("lead", [
      { status_contrato: "proposta" },
    ])).toBe("lead");
  });

  it("contrato ativo continua promovendo lead para ativo", () => {
    expect(resolveClientStatusAfterContractSync("lead", [
      { status_contrato: "ativo" },
    ])).toBe("ativo");
  });

  it("mantém as regras contratuais efetivas de pausado e encerrado", () => {
    expect(inferClientStatusFromContracts([{ status_contrato: "pausado" }])).toBe("pausado");
    expect(inferClientStatusFromContracts([
      { status_contrato: "encerrado" },
      { status_contrato: "encerrado" },
    ])).toBe("encerrado");
  });
});
