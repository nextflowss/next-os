import { describe, expect, it } from "vitest";
import { matchesOpenReceivableClientSearch } from "./receivableClientSearch";

const clients = new Map([
  ["cliente-1", {
    id: "cliente-1",
    nome: "Gilielton Sousa Silva",
    nome_fantasia: "Zéphones",
    razao_social: "Comércio de Celulares",
    cpf: "047.179.843-66",
  }],
  ["cliente-2", {
    id: "cliente-2",
    nome: "Empresa Oliveira",
    razao_social: "Oliveira Serviços Ltda",
    cnpj: "12.345.678/0001-90",
  }],
]);
const contracts = new Map([
  ["contrato-1", { id: "contrato-1", cliente_id: "cliente-1" }],
]);
const debt = {
  id: "recebivel-1",
  natureza: "conta_receber",
  status_pagamento: "pendente",
  cliente_id: "cliente-1",
  saldo_aberto: 800,
  favorecido: "Zéphones",
};

describe("busca de débitos em aberto por cliente", () => {
  it.each(["Gilielton", "GILIELTON SOUSA", "Zephones", "comercio de celulares"])(
    "localiza cliente por nome ou razão social: %s",
    (query) => expect(matchesOpenReceivableClientSearch(debt, query, clients, contracts)).toBe(true),
  );

  it.each(["04717984366", "047.179.843-66", "cpf: 047.179.843-66", "179843"])(
    "localiza CPF com ou sem máscara: %s",
    (query) => expect(matchesOpenReceivableClientSearch(debt, query, clients, contracts)).toBe(true),
  );

  it.each(["12345678000190", "12.345.678/0001-90", "CNPJ: 12.345.678/0001-90"])(
    "localiza CNPJ da pessoa jurídica: %s",
    (query) => {
      const companyDebt = { ...debt, cliente_id: "cliente-2", favorecido: "Oliveira Serviços" };
      expect(matchesOpenReceivableClientSearch(companyDebt, query, clients, contracts)).toBe(true);
    },
  );

  it("não mistura contas de clientes diferentes", () => {
    expect(matchesOpenReceivableClientSearch(debt, "12.345.678/0001-90", clients, contracts)).toBe(false);
    expect(matchesOpenReceivableClientSearch(debt, "Oliveira", clients, contracts)).toBe(false);
  });

  it("localiza o cliente pelo contrato quando cliente_id está ausente", () => {
    const linkedDebt = { ...debt, cliente_id: "", contrato_id: "contrato-1", favorecido: "" };
    expect(matchesOpenReceivableClientSearch(linkedDebt, "Gilielton", clients, contracts)).toBe(true);
    expect(matchesOpenReceivableClientSearch(linkedDebt, "04717984366", clients, contracts)).toBe(true);
  });

  it("aceita nome do favorecido em conta manual sem cadastro vinculado", () => {
    const manualDebt = { ...debt, cliente_id: "", favorecido: "Maria Oliveira" };
    expect(matchesOpenReceivableClientSearch(manualDebt, "maria", clients, contracts)).toBe(true);
    expect(matchesOpenReceivableClientSearch(manualDebt, "04717984366", clients, contracts)).toBe(false);
  });

  it("inclui parcelas parcialmente pagas e vencidas que ainda têm saldo", () => {
    expect(matchesOpenReceivableClientSearch({ ...debt, status_pagamento: "parcial", saldo_aberto: 200 }, "Zephones", clients, contracts)).toBe(true);
    expect(matchesOpenReceivableClientSearch({ ...debt, status_pagamento: "atrasado" }, "Gilielton", clients, contracts)).toBe(true);
  });

  it.each(["pago", "cancelado"])(
    "exclui débitos %s",
    (status_pagamento) => expect(matchesOpenReceivableClientSearch({ ...debt, status_pagamento }, "Gilielton", clients, contracts)).toBe(false),
  );

  it("exclui contas sem saldo e lançamentos de saída", () => {
    expect(matchesOpenReceivableClientSearch({ ...debt, saldo_aberto: 0 }, "Gilielton", clients, contracts)).toBe(false);
    expect(matchesOpenReceivableClientSearch({ ...debt, natureza: "conta_pagar" }, "Gilielton", clients, contracts)).toBe(false);
  });
});
