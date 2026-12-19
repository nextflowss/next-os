import { describe, expect, it } from "vitest";
import {
  contractCyclePeriodAtIndex,
  contractCyclePeriodForCycle,
  contractCyclePeriodForDate,
  contractCyclePeriodForMonth,
  contractCyclePeriods,
  cyclePeriodDisplay,
  cycleIntersectsCalendarMonth,
  formatCyclePeriodCompact,
  formatCyclePeriodNumeric,
  cycleNameForPeriod,
  paymentDueDateAfterPeriod,
  validateOperationalCycleDates,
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
    expect(cycleNameForPeriod(first, "Claudio Veiculos")).toBe("Ciclo 19 out → 18 nov - Claudio Veiculos");
    expect(paymentDueDateAfterPeriod(first.endDate, 20)).toBe("2026-11-20");
  });

  it("apresenta o periodo real por data sem caixa alta", () => {
    const cycle = {
      contrato_id: "contract-1",
      mes_referencia: "2026-10",
      prazo_do_mes: "2026-11-18",
    };
    const period = contractCyclePeriodForCycle(cycle, claudioContract);
    expect(period).toMatchObject({ startDate: "2026-10-19", endDate: "2026-11-18" });
    expect(formatCyclePeriodNumeric(period)).toBe("19/10 a 18/11");
    expect(formatCyclePeriodCompact(period)).toBe("19 out → 18 nov");
    expect(cyclePeriodDisplay(cycle, claudioContract)).toBe("19 out → 18 nov");
    expect(cyclePeriodDisplay(cycle, claudioContract, "numeric")).toBe("19/10 a 18/11");
    expect(cyclePeriodDisplay(cycle, claudioContract)).not.toMatch(/[A-Z]{3}/);
  });

  it("inclui o ano apenas quando o periodo atravessa o ano", () => {
    const period = contractCyclePeriodAtIndex(claudioContract, 2);
    expect(formatCyclePeriodCompact(period)).toBe("19 dez 2026 → 18 jan 2027");
    expect(formatCyclePeriodNumeric(period)).toBe("19/12/2026 a 18/01/2027");
  });

  it("não encaixa ciclo histórico anterior ao contrato no primeiro período válido", () => {
    const contract = {
      data_inicio: "2026-09-01",
      data_fim: "2027-02-28",
      duracao_minima_meses: 6,
    };
    const legacyCycle = {
      mes_referencia: "2026-08",
      prazo_do_mes: "2026-08-31",
    };
    expect(contractCyclePeriodForCycle(legacyCycle, contract)).toBeNull();
    expect(cyclePeriodDisplay(legacyCycle, contract)).toBe("Fora da vigência do contrato");
  });
});

describe("periodo operacional independente", () => {
  it("separa inicio, fim e prazo limite, inclusive entre meses diferentes", () => {
    expect(validateOperationalCycleDates("2026-11-17", "2026-12-16", "2026-12-20"))
      .toEqual({ startDate: "2026-11-17", endDate: "2026-12-16", dueDate: "2026-12-20", monthRef: "2026-11" });
    expect(cyclePeriodDisplay({ periodo_inicio: "2026-11-17", periodo_fim: "2026-12-16", prazo_do_mes: "2026-12-20" }, {}, "numeric"))
      .toBe("17/11 a 16/12");
  });
  it("rejeita datas inexistentes, invertidas e limite anterior ao inicio", () => {
    expect(() => validateOperationalCycleDates("2026-11-31", "2026-12-16", "2026-12-20")).toThrow();
    expect(() => validateOperationalCycleDates("2026-12-17", "2026-12-16", "2026-12-20")).toThrow(/anterior/);
    expect(() => validateOperationalCycleDates("2026-11-17", "2026-12-16", "2026-11-16")).toThrow(/anterior/);
  });
});


describe("Filtro de mês pelo período do ciclo", () => {
  it("inclui dezembro e janeiro, mesmo com o fim no primeiro dia do ano", () => {
    const cycle = { periodo_inicio: "2026-12-31", periodo_fim: "2027-01-01", prazo_do_mes: "2027-02-05", mes_referencia: "2026-12" };
    expect(["2026-11", "2026-12", "2027-01", "2027-02"].map((month) =>
      cycleIntersectsCalendarMonth(cycle, {}, month))).toEqual([false, true, true, false]);
  });

  it("usa o período contratual em ciclos antigos e ignora vigências não confirmadas", () => {
    const legacy = { mes_referencia: "2026-10", prazo_do_mes: "2026-11-18" };
    expect(cycleIntersectsCalendarMonth(legacy, claudioContract, "2026-11")).toBe(true);
    expect(cycleIntersectsCalendarMonth(legacy, claudioContract, "2026-12")).toBe(false);
    expect(cycleIntersectsCalendarMonth(legacy, {}, "2026-11")).toBe(false);
  });

  it("rejeita datas civis inválidas", () => {
    expect(cycleIntersectsCalendarMonth({ periodo_inicio: "2027-02-30", periodo_fim: "2027-03-01" }, {}, "2027-03")).toBe(false);
  });
});
