import { describe, expect, it } from "vitest";
import { calculateContractEndDate } from "@/services/contratos/contract-term";

describe("calculateContractEndDate", () => {
  it("calcula seis meses inclusivos a partir do primeiro dia do mês", () => {
    expect(calculateContractEndDate("2026-05-01", 6)).toBe("2026-10-31");
  });

  it("preserva período inclusivo quando começa no meio do mês", () => {
    expect(calculateContractEndDate("2026-05-15", 6)).toBe("2026-11-14");
  });

  it("trata corretamente datas no fim do mês", () => {
    expect(calculateContractEndDate("2026-01-31", 1)).toBe("2026-02-28");
  });

  it("não calcula sem data ou duração válida", () => {
    expect(calculateContractEndDate("", 6)).toBe("");
    expect(calculateContractEndDate("2026-05-01", 0)).toBe("");
  });
});
