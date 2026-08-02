import { describe, expect, it } from "vitest";
import { getNextContractCode, normalizeContractCode } from "@/lib/nextos";

describe("código de apresentação do contrato", () => {
  it("preserva códigos legados e o novo formato concorrente-seguro", () => {
    expect(normalizeContractCode("CONTRATO 0026")).toBe("0026");
    expect(normalizeContractCode("CTR-2027-ABC12345")).toBe("CTR-2027-ABC12345");
  });

  it("não depende de count ou max para gerar o próximo código", async () => {
    const code = await getNextContractCode();
    expect(code).toMatch(/^CTR-\d{4}-[A-Z0-9]{8}$/);
  });
});
