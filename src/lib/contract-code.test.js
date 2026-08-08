import { describe, expect, it } from "vitest";
import { createChronologicalContractCode, getNextContractCode, normalizeContractCode } from "@/lib/nextos";

describe("c?digo de apresenta??o do contrato", () => {
  it("preserva c?digos legados e o novo formato concorrente-seguro", () => {
    expect(normalizeContractCode("CONTRATO 0026")).toBe("0026");
    expect(normalizeContractCode("CTR-2027-ABC12345")).toBe("CTR-2027-ABC12345");
    expect(normalizeContractCode("CTR-20260807-143052123-A1B2")).toBe("CTR-20260807-143052123-A1B2");
  });

  it("gera um c?digo cronol?gico sem depender de count ou max", async () => {
    const code = await getNextContractCode();
    expect(code).toMatch(/^CTR-\d{8}-\d{9}-[A-Z0-9]{4}$/);
  });

  it("mant?m a ordena??o cronol?gica e um sufixo antic colis?o", () => {
    const earlier = createChronologicalContractCode("2026-08-08T01:30:52.123Z", "a1b2");
    const later = createChronologicalContractCode("2026-08-08T01:30:53.001Z", "c3d4");

    expect(earlier).toBe("CTR-20260807-223052123-A1B2");
    expect(later).toBe("CTR-20260807-223053001-C3D4");
    expect(earlier.localeCompare(later)).toBeLessThan(0);
  });
});

