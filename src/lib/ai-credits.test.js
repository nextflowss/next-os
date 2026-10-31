import { describe, expect, it } from "vitest";
import { creditProgressTone, formatCompactCredits } from "./ai-credits";

describe("formatCompactCredits", () => {
  it("usa k e M em vez de separadores longos", () => {
    expect(formatCompactCredits(10_000)).toBe("10k");
    expect(formatCompactCredits(100_000)).toBe("100k");
    expect(formatCompactCredits(2_000_000)).toBe("2M");
    expect(formatCompactCredits(2_500_000)).toBe("2,5M");
  });

  it("mantem numeros pequenos e fracionados legiveis", () => {
    expect(formatCompactCredits(999)).toBe("999");
    expect(formatCompactCredits(0.4)).toBe("0,4");
    expect(formatCompactCredits(12.46)).toBe("12,5");
    expect(formatCompactCredits(null)).toBe("0");
  });
});

describe("creditProgressTone", () => {
  it("sinaliza proximidade e estouro da franquia", () => {
    expect(creditProgressTone(79)).toBe("normal");
    expect(creditProgressTone(80)).toBe("warning");
    expect(creditProgressTone(100)).toBe("danger");
  });
});
