import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";

const auth = vi.hoisted(() => ({ denied: [] }));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ canAccessModule: (module) => !auth.denied.includes(module) }),
}));

import OSDocs, { OPERATION_GUIDES, PRODUCTION_SHORTCUTS } from "./OSDocs";
import { canOpenManualRoute, filterManualGuides, GUIDE_CONTEXT, MODULE_BY_PATH } from "@/features/os/docs/manualToolkit";

const expectedLabels = ["Tarefas", "Ciclos", "Entregáveis", "Roteiros IA"];
const expectedRoutes = ["/os/tarefas", "/os/ciclos", "/os/pecas", "/os/roteiros"];

function LocationProbe() {
  const { search } = useLocation();
  return <output data-testid="manual-location">{search}</output>;
}
function renderDocs(entry = "/os/docs") {
  return render(<MemoryRouter initialEntries={[entry]}><LocationProbe /><OSDocs /></MemoryRouter>);
}
afterEach(() => { cleanup(); auth.denied = []; });

describe("Manual interativo Next OS", () => {
  it("abre o componente real e preserva os atalhos canonicos", () => {
    expect(PRODUCTION_SHORTCUTS.map((item) => item.label)).toEqual(expectedLabels);
    expect(PRODUCTION_SHORTCUTS.map((item) => item.to)).toEqual(expectedRoutes);
    renderDocs();
    expect(screen.getByRole("heading", { name: "Manual de Operação do Next OS" })).toBeTruthy();
    for (const route of expectedRoutes) {
      expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === route)).toBe(true);
    }
    expect(screen.getByRole("article", { name: "Primeiros passos no Next OS" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Passo a passo" })).toBeTruthy();
  });

  it("documenta os modulos principais sem confundir salvar, ativar e cobrar", () => {
    for (const id of ["propostas", "projetos", "cobrancas", "central-ia", "portal", "caixa", "simulador", "hoje", "visao-geral", "mensuracao", "usuarios", "pecas"]) {
      expect(OPERATION_GUIDES.some((guide) => guide.id === id)).toBe(true);
      expect(GUIDE_CONTEXT[id]).toBeTruthy();
    }
    const contracts = OPERATION_GUIDES.find((guide) => guide.id === "contratos");
    expect(contracts.steps.join(" ")).toContain("o Next preserva o que já foi recebido e atualiza apenas o saldo em aberto");
    expect(OPERATION_GUIDES.find((guide) => guide.id === "pecas").steps.join(" ")).toContain("Publicação prevista");
    expect(Object.keys(MODULE_BY_PATH).length).toBeGreaterThan(10);
  });

  it("busca procedimentos ignorando acentos e nao oculta o resultado principal", () => {
    renderDocs();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar no manual" }), { target: { value: "GOOGLE DRIVE" } });
    expect(screen.getByRole("article", { name: "Usar a estrutura do Google Drive" })).toBeTruthy();
    expect(screen.queryByRole("article", { name: "Executar tarefas da produção" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
    expect(screen.getByRole("article", { name: "Primeiros passos no Next OS" })).toBeTruthy();
    expect(filterManualGuides(OPERATION_GUIDES, "CONTRATO").length).toBeGreaterThan(0);
  });

  it("filtra por categoria, muda assunto no mobile e cria link para o guia", () => {
    renderDocs();
    fireEvent.click(screen.getByRole("button", { name: "IA e conteúdo" }));
    expect(screen.getByRole("article", { name: "Criar e recuperar Roteiros IA" })).toBeTruthy();
    expect(screen.queryByRole("article", { name: "Criar, revisar e emitir contrato" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Assunto" }), { target: { value: "central-ia" } });
    expect(screen.getByRole("article", { name: "Consultar a Central IA" })).toBeTruthy();
    expect(screen.getByTestId("manual-location").textContent).toContain("guia=central-ia");
  });

  it("aceita link direto para tutorial especifico", () => {
    renderDocs("/os/docs?guia=portal");
    expect(screen.getByRole("article", { name: "Acompanhar o Portal do Cliente" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Abrir Ciclos/ }).getAttribute("href")).toBe("/os/ciclos");
  });

  it("os passos sao marcaveis sem executar tarefas reais, com progresso e reinicio", () => {
    renderDocs();
    const guide = screen.getByRole("article", { name: "Primeiros passos no Next OS" });
    expect(within(guide).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
    fireEvent.click(within(guide).getByRole("checkbox", { name: "Concluir passo 1" }));
    expect(within(guide).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    expect(within(guide).getByText(/A marcação é apenas para seu estudo/)).toBeTruthy();
    fireEvent.click(within(guide).getByRole("button", { name: "Reiniciar" }));
    expect(within(guide).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });

  it("permite navegar pelo fluxo inicial e preserva os links dos modulos", () => {
    renderDocs();
    fireEvent.click(screen.getByRole("button", { name: /Comece nesta ordem/ }));
    expect(screen.getByText("Etapa 01 de 8")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Abrir CRM/ }).getAttribute("href")).toBe("/os/clientes");
    fireEvent.click(screen.getByRole("button", { name: "Próxima etapa" }));
    expect(screen.getByText("Etapa 02 de 8")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Abrir Propostas/ }).getAttribute("href")).toBe("/os/propostas");
    fireEvent.click(screen.getByRole("button", { name: "Etapa anterior" }));
    expect(screen.getByText("Etapa 01 de 8")).toBeTruthy();
  });

  it("os atalhos respeitam o acesso real: sem permissao nao vira link", () => {
    auth.denied = ["roteiros_ia", "central_ia_producao", "central_ia_comercial"];
    renderDocs("/os/docs?guia=roteiros");
    expect(screen.getByRole("article", { name: "Criar e recuperar Roteiros IA" })).toBeTruthy();
    expect(screen.getAllByText("Acesso indisponível para este perfil").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === "/os/roteiros")).toBe(false);
    expect(canOpenManualRoute("/os/central-ia", () => false)).toBe(false);
    expect(canOpenManualRoute("/os/nao-existe", () => true)).toBe(false);
  });

  it("FAQ orienta e abre o tutorial sem sair do manual", () => {
    renderDocs();
    fireEvent.click(screen.getByText("Salvar um contrato gera cobranças automaticamente?"));
    const faq = screen.getByText("Salvar um contrato gera cobranças automaticamente?").closest("details");
    fireEvent.click(within(faq).getByRole("button", { name: /Ver tutorial/ }));
    expect(screen.getByRole("article", { name: "Criar, revisar e emitir contrato" })).toBeTruthy();
    expect(screen.getByTestId("manual-location").textContent).toContain("guia=contratos");
  });

  it("pesquisa sem resultado oferece recuperacao", () => {
    renderDocs();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar no manual" }), { target: { value: "xyzcondicaoimpossivel" } });
    expect(screen.getByText("Nenhum guia encontrado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(screen.getByRole("article", { name: "Primeiros passos no Next OS" })).toBeTruthy();
  });
});
