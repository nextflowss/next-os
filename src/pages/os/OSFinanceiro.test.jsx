import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useNavigate } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  listResources: vi.fn(), getCompanyBranding: vi.fn(), exportPDF: vi.fn(),
  allowCreate: true, hasCash: true, plan: "business",
}));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({
    canPerform: (action) => action === "read" || mocks.allowCreate,
    canAccessModule: (module) => module === "financeiro_caixa" ? mocks.hasCash : true,
    accessProfile: { empresa_id: "tenant-finance-test", empresa_plano: mocks.plan },
    isAdmin: mocks.allowCreate,
  }),
}));
vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: {
    listResources: mocks.listResources,
    getCompanyBranding: mocks.getCompanyBranding,
  },
}));
// Exportacao e rede sao limites externos; pagina, toolbar, filtros e tabelas sao reais.
vi.mock("@/features/os/financeiro/exportFinanceiroPDF", () => ({ exportFinanceiroPDF: mocks.exportPDF }));

import OSFinanceiro from "./OSFinanceiro";

const ROUTES = [
  ["caixa", "Caixa"], ["receber", "Cobranças"],
  ["pagar", "Despesas"], ["relatorios", "Resultado do negócio"],
];
function emptyResources() {
  return { Financeiro: [], Cliente: [], Contrato: [], Catalogo: [], Projeto: [], CicloMensal: [], Patrimonio: [] };
}
function resourcesWithAccounts() {
  const data = emptyResources();
  data.Cliente = [
    { id: "alfa", nome: "Cliente Alfa", cpf: "111.222.333-44", tipo_pessoa: "pf" },
    { id: "beta", nome: "Cliente Beta", cnpj: "11.222.333/0001-44", tipo_pessoa: "pj" },
  ];
  const account = { natureza: "conta_receber", tipo_movimento: "entrada", status_pagamento: "pendente", data_vencimento: "2099-12-31" };
  data.Financeiro = [
    { ...account, id: "a", cliente_id: "alfa", registro_financeiro: "Parcela Alfa", total_previsto: 500, total_baixado: 200, saldo_aberto: 300, status_pagamento: "parcial" },
    { ...account, id: "b", cliente_id: "beta", registro_financeiro: "Parcela Beta", total_previsto: 700, total_baixado: 0, saldo_aberto: 700 },
    { ...account, id: "paid", cliente_id: "alfa", registro_financeiro: "Parcela Liquidada", total_previsto: 40, total_baixado: 40, saldo_aberto: 0, status_pagamento: "pago" },
    { ...account, id: "cancelled", cliente_id: "alfa", registro_financeiro: "Parcela Cancelada", total_previsto: 50, total_baixado: 0, saldo_aberto: 50, status_pagamento: "cancelado" },
    { ...account, id: "out", natureza: "conta_pagar", tipo_movimento: "saida", favorecido: "Fornecedor Gama", registro_financeiro: "Conta Gama", total_previsto: 150, saldo_aberto: 150 },
  ];
  return data;
}
function Navigation() {
  const navigate = useNavigate();
  return <nav aria-label="Navegar no teste">{ROUTES.map(([path, title]) => (
    <button key={path} type="button" onClick={() => navigate(`/os/financeiro/${path}`)}>Ir para {title}</button>
  ))}</nav>;
}
function mount(view = "receber") {
  return render(<MemoryRouter initialEntries={[`/os/financeiro/${view}`]}><Navigation /><OSFinanceiro /></MemoryRouter>);
}
async function loaded(view) {
  const result = mount(view);
  await waitFor(() => expect(mocks.listResources).toHaveBeenCalled());
  await waitFor(() => expect(result.container.querySelector(".animate-spin")).toBeNull());
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  // JSDOM nao oferece esta API do navegador usada pelo Recharts.
  // Mantemos o componente CashDashboard real; somente a medicao e simulada.
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: { width: 640, height: 240 } }]); }
    unobserve() {}
    disconnect() {}
  });
  mocks.allowCreate = true;
  mocks.hasCash = true;
  mocks.plan = "business";
  mocks.listResources.mockResolvedValue(emptyResources());
  mocks.getCompanyBranding.mockResolvedValue({});
  mocks.exportPDF.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Financeiro - renderizacao real das rotas", () => {
  it.each(ROUTES)("abre %s sem tela branca, mesmo sem registros", async (view, title) => {
    await loaded(view);
    expect(screen.getByRole("heading", { name: title, level: 1 })).toBeTruthy();
    expect(mocks.listResources).toHaveBeenCalledWith(expect.arrayContaining(["Financeiro", "Cliente", "Contrato"]));
  });

  it.each(ROUTES)("mantem %s consultavel sem permissoes de escrita", async (view, title) => {
    mocks.allowCreate = false;
    mocks.hasCash = false;
    mocks.plan = "start";
    await loaded(view);
    expect(screen.getByRole("heading", { name: title, level: 1 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^(Nova cobrança|Nova despesa|Novo lançamento)$/ })).toBeNull();
    expect(mocks.listResources.mock.calls[0][0]).not.toContain("Patrimonio");
  });

  it("não inventa saldo zero quando a leitura falha e permite tentar novamente", async () => {
    mocks.listResources.mockRejectedValueOnce(new Error("503"));
    mount();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /A receber/ })).toBeNull();
    mocks.listResources.mockResolvedValue(resourcesWithAccounts());
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /A receber/ }).textContent).toMatch(/1\.000,00/));
  });

  it("preserva saldo parcial e exclui quitadas/canceladas da lista aberta", async () => {
    mocks.listResources.mockResolvedValue(resourcesWithAccounts());
    await loaded("receber");
    expect(screen.getAllByText("Parcela Alfa").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Parcela Beta").length).toBeGreaterThan(0);
    expect(screen.queryByText("Conta Gama")).toBeNull();
    expect(screen.getByRole("button", { name: /A receber/ }).textContent).toMatch(/1\.000,00/);
    expect(screen.getAllByText("Parcial").length).toBeGreaterThan(0);
    expect(screen.queryByText("Parcela Liquidada")).toBeNull();
    expect(screen.queryByText("Parcela Cancelada")).toBeNull();
  });

  it.each([
    ["Cliente Alfa", "Parcela Alfa", "Parcela Beta"],
    ["11122233344", "Parcela Alfa", "Parcela Beta"],
    ["11.222.333/0001-44", "Parcela Beta", "Parcela Alfa"],
  ])("pesquisa por nome/documento (%s) sem perder a renderizacao", async (query, found, excluded) => {
    mocks.listResources.mockResolvedValue(resourcesWithAccounts());
    await loaded("receber");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar cliente por nome CPF ou CNPJ" }), { target: { value: query } });
    expect(screen.getAllByText(found).length).toBeGreaterThan(0);
    expect(screen.queryByText(excluded)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca de cliente" }));
    expect(screen.getAllByText(excluded).length).toBeGreaterThan(0);
    // O filtro e local: nao consultar novamente a cada tecla.
    expect(mocks.listResources).toHaveBeenCalledTimes(1);
  });

  it("abre filtro flutuante e seleciona parciais preservando os controles", async () => {
    mocks.listResources.mockResolvedValue(resourcesWithAccounts());
    await loaded("receber");
    fireEvent.click(screen.getByRole("button", { name: /^Status/ }));
    const panel = screen.getByRole("dialog", { name: "Status" });
    fireEvent.change(within(panel).getByRole("combobox"), { target: { value: "parcial" } });
    fireEvent.click(within(panel).getByRole("button", { name: "OK" }));
    expect(screen.getAllByText("Parcela Alfa").length).toBeGreaterThan(0);
    expect(screen.queryByText("Parcela Beta")).toBeNull();
    expect(screen.getByRole("button", { name: /^Status/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("navega receber, pagar, caixa e retorna sem manter a busca anterior", async () => {
    mocks.listResources.mockResolvedValue(resourcesWithAccounts());
    await loaded("receber");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar cliente por nome CPF ou CNPJ" }), { target: { value: "Cliente Alfa" } });
    fireEvent.click(screen.getByRole("button", { name: "Ir para Despesas" }));
    await waitFor(() => expect(screen.getAllByText("Conta Gama").length).toBeGreaterThan(0));
    expect(screen.queryByRole("searchbox", { name: "Buscar cliente por nome CPF ou CNPJ" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ir para Caixa" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Caixa", level: 1 })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Ir para Cobranças" }));
    await waitFor(() => expect(screen.getAllByText("Parcela Beta").length).toBeGreaterThan(0));
    const search = screen.getByRole("searchbox", { name: "Buscar cliente por nome CPF ou CNPJ" });
    expect(/** @type {HTMLInputElement} */ (search).value).toBe("");
  });

  it("mantem exportacao com a mesma base filtrada", async () => {
    mocks.listResources.mockResolvedValue(resourcesWithAccounts());
    await loaded("receber");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar cliente por nome CPF ou CNPJ" }), { target: { value: "Cliente Alfa" } });
    fireEvent.click(screen.getByRole("button", { name: "Baixar PDF" }));
    expect(mocks.exportPDF).toHaveBeenCalledWith(expect.objectContaining({ view: "receber", items: [expect.objectContaining({ id: "a", saldo_aberto: 300 })] }));
  });
});