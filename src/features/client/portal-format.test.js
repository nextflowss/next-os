import { describe, expect, it } from "vitest";
import {
  compactScheduleTitle,
  competencyLabel,
  cyclePeriodLabel,
  formatBrazilDocument,
  formatCurrency,
  historyMonth,
  portalRelativeDate,
  scriptApprovalMeta,
} from "./portal-format";

describe("formatacao pura do Portal", () => {
  it("preserva rótulos de período do ciclo, inclusive virada de mês", () => {
    expect(cyclePeriodLabel("2026-10", "2026-10-31")).toBe("outubro 2026");
    expect(cyclePeriodLabel("2026-10", "2026-11-19")).toBe("out/nov 2026");
    expect(historyMonth("2026-12", "2027-01-05")).toBe("dez 2026/jan 2027");
    expect(competencyLabel("2026-11")).toBe("Novembro 2026");
  });

  it("mantém moeda e documentos brasileiros", () => {
    expect(formatCurrency(1290)).toContain("1.290,00");
    expect(formatBrazilDocument("12345678901")).toEqual({ label: "CPF", value: "123.456.789-01" });
    expect(formatBrazilDocument("12345678000199")).toEqual({ label: "CNPJ", value: "12.345.678/0001-99" });
  });

  it("remove títulos genéricos da agenda sem ocultar um título útil", () => {
    expect(compactScheduleTitle({ title: "Gravação" }, "Cliente")).toBe("");
    expect(compactScheduleTitle({ title: "Cliente" }, "Cliente")).toBe("");
    expect(compactScheduleTitle({ title: "Campanha Black Friday" }, "Cliente")).toBe("Campanha Black Friday");
  });

  it("preserva os estados visuais de aprovação e datas inválidas", () => {
    expect(scriptApprovalMeta("aprovado").label).toBe("Aprovado");
    expect(scriptApprovalMeta("ajuste_solicitado").label).toBe("Ajuste solicitado");
    expect(scriptApprovalMeta("pendente").label).toBe("Aguardando aprovação");
    expect(portalRelativeDate("valor-invalido")).toBe("");
  });
});
