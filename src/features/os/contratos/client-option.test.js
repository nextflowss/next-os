import { describe, expect, it } from "vitest";
import { buildContractClientOption } from "@/features/os/contratos/client-option";

describe("buildContractClientOption", () => {
  it("distingue clientes com mesmo nome por empresa e CNPJ", () => {
    const option = buildContractClientOption({
      id: "cliente-1",
      nome: "Claudio Lima de Oliveira",
      nome_fantasia: "Hiper Popular",
      razao_social: "C L DE OLIVEIRA LTDA",
      cnpj: "46.522.105/0001-01",
      cidade: "Vargem Grande",
      estado: "MA",
    });

    expect(option).toMatchObject({
      value: "cliente-1",
      label: "Claudio Lima de Oliveira — Hiper Popular",
      description: "CNPJ final 0101 • Vargem Grande • MA",
    });
    expect(option.keywords).toContain("46.522.105/0001-01");
    expect(option.keywords).toContain("C L DE OLIVEIRA LTDA");
  });

  it("mantem cliente pessoa fisica legivel e mostra CPF final", () => {
    const option = buildContractClientOption({
      id: "cliente-2",
      nome: "Maria Silva",
      cpf: "123.456.789-00",
      cidade: "São Luís",
      estado: "MA",
    });

    expect(option.label).toBe("Maria Silva");
    expect(option.description).toBe("CPF final 8900 • São Luís • MA");
  });
});
