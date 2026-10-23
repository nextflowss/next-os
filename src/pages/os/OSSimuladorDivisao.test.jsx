import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import OSSimuladorDivisao from "./OSSimuladorDivisao";

const mocks = vi.hoisted(() => ({
  listResources: vi.fn(), getRecord: vi.fn(), directory: vi.fn(),
  save: vi.fn(), commit: vi.fn(), success: vi.fn(), error: vi.fn(),
  empresaId: "empresa-A",
}));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ canPerform: () => true, empresaId: mocks.empresaId }),
}));
vi.mock("@/services/access/access.service", () => ({
  accessService: { listResponsibleDirectory: mocks.directory },
  authorizedDataService: { listResources: mocks.listResources, getRecord: mocks.getRecord },
}));
vi.mock("@/commands/financeiro/divisao.commands", () => ({
  salvarDivisaoFinanceira: mocks.save, lancarDivisaoFinanceira: mocks.commit,
}));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));

const profiles = [
  { id: "team-1", user_id: "base-1", nome: "Ana Silva", papel: "producao", status: "ativo" },
  { id: "team-2", user_id: "base-2", nome: "Bruno Costa", papel: "admin", status: "ativo" },
  { id: "team-duplicate", user_id: "base-1", nome: "Ana Silva", papel: "producao", status: "ativo" },
  { id: "team-invite", user_id: "", nome: "Convidado", papel: "producao", status: "convidado" },
  { id: "team-blocked", user_id: "base-3", nome: "Suspenso", papel: "producao", status: "suspenso" },
  { id: "team-removed", user_id: "base-4", nome: "Revogado", papel: "comercial", status: "revogado" },
  { id: "team-archived", user_id: "base-5", nome: "Arquivado", papel: "producao", status: "ativo", arquivado: true },
];

const dataset = {
  SimulacaoDivisao: [],
  Catalogo: [{ id: "prod-drone", nome_produto: "Skyline Capture", preco: 1000, status: "ativo" }],
  Cliente: [{ id: "cliente-01", nome: "Cliente" }],
  Contrato: [{ id: "contrato-01", nome_contrato: "Contrato Teste", cliente_id: "cliente-01", status_contrato: "ativo" }],
  CicloMensal: [{ id: "ciclo-01", nome_ciclo: "Outubro - Cliente", cliente_id: "cliente-01", contrato_id: "contrato-01", produto_id: "prod-drone", mes_referencia: "2026-10" }],
  Projeto: [],
};

function setup() {
  return render(<MemoryRouter><OSSimuladorDivisao /></MemoryRouter>);
}
async function selector(index = 1) {
  return screen.findByRole("combobox", { name: `Selecionar favorecido da função ${index}` });
}

describe("Simulador de Divisão — favorecidos da equipe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.empresaId = "empresa-A";
    mocks.listResources.mockResolvedValue(dataset);
    mocks.directory.mockResolvedValue(profiles);
    mocks.save.mockResolvedValue({ success: true, data: { id: "sim-01", status: "rascunho" } });
    mocks.commit.mockResolvedValue({ simulation: { status: "lancada" }, ids: ["conta-1", "conta-2", "conta-3", "conta-4"] });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it("lista equipe ativa e vinculada: sem convidados, suspensos, revogados, arquivados ou acesso duplicado", async () => {
    setup();
    const select = await selector();
    expect(mocks.directory).toHaveBeenCalledWith("Cliente");
    const options = within(select).getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual([
      "Selecionar usuário", "Ana Silva · Produção", "Bruno Costa · Admin", "Digitar nome",
    ]);
    expect(screen.queryByText("Suspenso")).toBeNull();
    expect(screen.queryByText("Convidado")).toBeNull();
    expect(screen.queryAllByPlaceholderText("Nome de quem receberá")).toHaveLength(0);

    fireEvent.change(select, { target: { value: "profile:team-1" } });
    expect(/** @type {HTMLSelectElement} */ (select).value).toBe("profile:team-1");
    expect(screen.queryAllByPlaceholderText("Nome de quem receberá")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Salvar simulação" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0].linhas[0]).toMatchObject({ profissional: "Ana Silva" });
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("vincula ciclo, usa equipe cadastrada e gera quatro contas a pagar sem alterar os valores", async () => {
    setup();
    const context = await screen.findByLabelText(/Vincular a ciclo ou projeto/);
    fireEvent.change(context, { target: { value: "ciclo:ciclo-01" } });
    await waitFor(() => expect(screen.getByDisplayValue("Skyline Capture")).toBeTruthy());
    expect(screen.getByDisplayValue("Piloto de drone")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reserva (%)"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Imposto (%)"), { target: { value: "10" } });
    for (let i = 1; i <= 4; i += 1) {
      fireEvent.change(await selector(i), { target: { value: i % 2 ? "profile:team-1" : "profile:team-2" } });
    }
    expect(screen.queryAllByPlaceholderText("Nome de quem receberá")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Gerar conta a pagar" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0]).toMatchObject({
      ciclo_mensal_id: "ciclo-01", cliente_id: "cliente-01",
      contrato_id: "contrato-01", produto_catalogo_id: "prod-drone",
    });
    expect(mocks.save.mock.calls[0][0].linhas.map((line) => line.profissional))
      .toEqual(["Ana Silva", "Bruno Costa", "Ana Silva", "Bruno Costa"]);
    expect(mocks.save.mock.calls[0][0].linhas.map((line) => line.percentual))
      .toEqual([25, 25, 15, 15]);
    await waitFor(() => expect(mocks.commit).toHaveBeenCalledWith("sim-01"));
    await waitFor(() => expect(screen.getByText(/Despesas já geradas/)).toBeTruthy());
  });

  it("mostra o botao Gerar conta a pagar sem quebra e preserva a confirmacao de geracao", async () => {
    setup();
    const button = screen.getByRole("button", { name: "Gerar conta a pagar" });
    expect(button.className).toContain("whitespace-nowrap");
    expect(button.className).toContain("text-xs");
    expect(button.title).toContain("Salvar a simulação");
    expect(screen.getByRole("button", { name: "Salvar simulação" })).toBeTruthy();
  });

  it("permite apagar 0 e editar porcentagens com virgula sem salvar rascunho incompleto", async () => {
    setup();
    const percentEditor = screen.getByRole("textbox", { name: "Percentual da função 2" });
    expect(/** @type {HTMLInputElement} */ (percentEditor).value).toBe("28");

    fireEvent.change(percentEditor, { target: { value: "" } });
    expect(/** @type {HTMLInputElement} */ (percentEditor).value).toBe("");
    expect(screen.getByRole("alert").textContent).toContain("função 2");
    expect(/** @type {HTMLButtonElement} */ (screen.getByRole("button", { name: "Salvar simulação" })).disabled).toBe(true);

    fireEvent.change(percentEditor, { target: { value: "28," } });
    expect(/** @type {HTMLInputElement} */ (percentEditor).value).toBe("28,");
    fireEvent.change(percentEditor, { target: { value: "28,5" } });
    expect(/** @type {HTMLInputElement} */ (percentEditor).value).toBe("28,5");

    // Ajustar outra participacao preserva a soma de 100% com reserva e imposto.
    fireEvent.change(screen.getByRole("textbox", { name: "Percentual da função 3" }),
      { target: { value: "16,5" } });
    expect(/** @type {HTMLButtonElement} */ (screen.getByRole("button", { name: "Salvar simulação" })).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Salvar simulação" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0].linhas.map((line) => line.percentual)).toEqual([25, 28.5, 16.5]);
    expect(mocks.save.mock.calls[0][0].reserva_percentual).toBe(14.5);
    expect(mocks.save.mock.calls[0][0].aliquota_imposto).toBe(15.5);
  });

  it("permite editar a reserva com virgula e exige que o campo deixe de estar vazio", async () => {
    setup();
    const reserve = screen.getByRole("textbox", { name: "Reserva (%)" });
    fireEvent.change(reserve, { target: { value: "" } });
    expect(/** @type {HTMLInputElement} */ (reserve).value).toBe("");
    expect(screen.getByRole("alert").textContent).toContain("reserva");
    fireEvent.change(reserve, { target: { value: "14,5" } });
    expect(/** @type {HTMLInputElement} */ (reserve).value).toBe("14,5");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("permite trocar um usuario por favorecido externo, sem conservar nome anterior indevidamente", async () => {
    setup();
    const select = await selector();
    fireEvent.change(select, { target: { value: "profile:team-1" } });
    fireEvent.change(select, { target: { value: "manual" } });
    const manual = screen.getByRole("textbox", { name: "Nome de quem receberá na função 1" });
    expect(/** @type {HTMLInputElement} */ (manual).value).toBe("");
    fireEvent.change(manual, { target: { value: "Prestador Externo" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar simulação" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0].linhas[0].profissional).toBe("Prestador Externo");
    expect(within(select).getByRole("option", { name: "Digitar nome" })).toBeTruthy();
  });

  it("preserva simulações antigas sem referencia de usuario e reconhece o nome unico da equipe", async () => {
    const original = {
      id: "sim-antiga", status: "rascunho", titulo: "Simulação antiga", valor_bruto: 2000,
      reserva_percentual: 10, aliquota_imposto: 10, linhas: [
        { id: "cargo-1", cargo: "Editor", percentual: 20, profissional: "Ana Silva" },
        { id: "cargo-2", cargo: "Outro", percentual: 10, profissional: "Prestador antigo" },
      ],
    };
    mocks.listResources.mockResolvedValue({ ...dataset, SimulacaoDivisao: [original] });
    setup();
    fireEvent.click(await screen.findByRole("button", { name: /Simulações salvas/ }));
    fireEvent.click(screen.getByRole("button", { name: /Simulação antiga/ }));
    const selected = await selector();
    expect(/** @type {HTMLSelectElement} */ (selected).value).toBe("profile:team-1");
    expect(/** @type {HTMLInputElement} */ (screen.getByRole("textbox", { name: "Nome de quem receberá na função 2" })).value)
      .toBe("Prestador antigo");
    fireEvent.click(screen.getByRole("button", { name: "Salvar simulação" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0].linhas.map((line) => line.profissional))
      .toEqual(["Ana Silva", "Prestador antigo"]);
    expect(mocks.save.mock.calls[0][1]).toBe("sim-antiga");
  });

  it("se a consulta falhar, o nome manual continua disponivel e nao bloqueia o salvamento", async () => {
    mocks.directory.mockRejectedValue(new Error("503"));
    setup();
    expect(await screen.findByText(/Equipe indisponível para seleção/)).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /Selecionar favorecido/ })).toBeNull();
    const inputs = screen.getAllByPlaceholderText("Nome de quem receberá");
    fireEvent.change(inputs[0], { target: { value: "Terceiro sem conta" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar simulação" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0].linhas[0].profissional).toBe("Terceiro sem conta");
  });

  it("sem usuarios ativos mostra o campo manual e a orientacao apropriada", async () => {
    mocks.directory.mockResolvedValue(profiles.filter((profile) => profile.status !== "ativo"));
    setup();
    expect(await screen.findByText(/Sem usuários ativos disponíveis/)).toBeTruthy();
    expect(screen.getAllByPlaceholderText("Nome de quem receberá")).toHaveLength(3);
  });

  it("troca de empresa descarta consulta anterior, mesmo quando chega atrasada", async () => {
    let resolvePrevious;
    let resolveNext;
    mocks.directory
      .mockImplementationOnce(() => new Promise((resolve) => { resolvePrevious = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
    const { rerender } = setup();
    await waitFor(() => expect(mocks.directory).toHaveBeenCalledTimes(1));
    mocks.empresaId = "empresa-B";
    rerender(<MemoryRouter><OSSimuladorDivisao /></MemoryRouter>);
    await waitFor(() => expect(mocks.directory).toHaveBeenCalledTimes(2));
    await act(async () => resolvePrevious([{ id: "team-A", user_id: "native-A", nome: "Pessoa da empresa A", status: "ativo", papel: "admin" }]));
    expect(screen.queryByRole("option", { name: /Pessoa da empresa A/ })).toBeNull();
    await act(async () => resolveNext([{ id: "team-B", user_id: "native-B", nome: "Pessoa da empresa B", status: "ativo", papel: "admin" }]));
    expect((await screen.findAllByRole("option", { name: /Pessoa da empresa B/ })).length).toBe(3);
    expect(screen.queryByRole("option", { name: /Pessoa da empresa A/ })).toBeNull();
  });

  it("manter o modo manual e um nome igual ao da equipe nao reatribui silenciosamente o favorecido", async () => {
    setup();
    const select = await selector();
    fireEvent.change(select, { target: { value: "manual" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Nome de quem receberá na função 1" }), {
      target: { value: "Ana Silva" },
    });
    expect(/** @type {HTMLSelectElement} */ (select).value).toBe("manual");
    fireEvent.click(screen.getByRole("button", { name: "Salvar simulação" }));
    await waitFor(() => expect(mocks.save.mock.calls[0][0].linhas[0].profissional).toBe("Ana Silva"));
  });
});
