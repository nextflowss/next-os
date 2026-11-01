import { describe, expect, it } from "vitest";
import {
  contractCyclePeriodAtIndex,
  contractCyclePeriodForDate,
  contractCyclePeriodForMonth,
  contractCyclePeriods,
  cycleNameForPeriod,
  paymentDueDateAfterPeriod,
} from "@/services/contratos/contract-cycle-period";

const claudioContract = {
  data_inicio: "2026-10-19",
  data_fim: "2027-01-18",
  duracao_minima_meses: 3,
};

describe("contract cycle periods", () => {
  it("mantem ciclos mensais ancorados no dia de inicio quando atravessam dois meses", () => {
    expect(contractCyclePeriods(claudioContract)).toEqual([
      { index: 0, startDate: "2026-10-19", endDate: "2026-11-18", monthRef: "2026-10", label: "out/nov 2026" },
      { index: 1, startDate: "2026-11-19", endDate: "2026-12-18", monthRef: "2026-11", label: "nov/dez 2026" },
      { index: 2, startDate: "2026-12-19", endDate: "2027-01-18", monthRef: "2026-12", label: "dez 2026/jan 2027" },
    ]);
  });

  it("em 1 de novembro ainda retorna o periodo iniciado em outubro", () => {
    expect(contractCyclePeriodForDate(claudioContract, "2026-11-01")).toMatchObject({
      monthRef: "2026-10",
      startDate: "2026-10-19",
      endDate: "2026-11-18",
      label: "out/nov 2026",
    });
  });

  it("vira para NOV/DEZ apenas em 19 de novembro", () => {
    expect(contractCyclePeriodForDate(claudioContract, "2026-11-19")).toMatchObject({
      monthRef: "2026-11",
      startDate: "2026-11-19",
      endDate: "2026-12-18",
      label: "nov/dez 2026",
    });
    expect(contractCyclePeriodForMonth(claudioContract, "2026-11")).toEqual(contractCyclePeriodAtIndex(claudioContract, 1));
  });

  it("gera nome abreviado e vencimento depois do fechamento do periodo", () => {
    const first = contractCyclePeriodAtIndex(claudioContract, 0);
    expect(cycleNameForPeriod(first, "Claudio Veiculos")).toBe("Ciclo out/nov 2026 - Claudio Veiculos");
    expect(paymentDueDateAfterPeriod(first.endDate, 20)).toBe("2026-11-20");
  });
});
