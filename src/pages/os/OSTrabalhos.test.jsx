// @ts-nocheck
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OSTrabalhos from "./OSTrabalhos";
import { authorizedDataService } from "@/services/access/access.service";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: {
    listResources: vi.fn(),
    command: vi.fn(),
  },
}));

vi.mock("@/commands/portfolio/trabalho.commands", () => ({
  arquivarTrabalho: vi.fn(),
  atualizarTrabalho: vi.fn(),
  criarTrabalho: vi.fn(),
  restaurarTrabalho: vi.fn(),
}));

vi.mock("@/services/core/command-result", () => ({
  unwrapCommandResult: vi.fn((value) => value),
}));

vi.mock("@/services/base44/function-gateway", () => ({
  invokeNextOSBackendFunction: vi.fn(),
}));

describe("OSTrabalhos colaboração", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizedDataService.listResources.mockResolvedValue({
      Trabalho: [],
      Cliente: [],
      MidiaPortfolio: [],
    });
    invokeNextOSBackendFunction.mockImplementation((_name, payload) => {
      if (payload?.operation === "resolve_collaboration") {
        return Promise.resolve({
          ok: true,
          resolved: true,
          available: {
            views: false,
            reach: false,
            likes: true,
            comments: false,
            saved: false,
            shares: false,
          },
          item: {
            permalink: payload.collaboration.permalink,
            likes: 42,
            metricas_origem: "instagram_public",
            metricas_json: JSON.stringify({ available: { likes: true } }),
          },
        });
      }
      if (payload?.operation === "import_collaboration") {
        return Promise.resolve({ ok: true, total: 1, connectionMode: "next_meta_app" });
      }
      return Promise.resolve({ ok: true });
    });
  });

  it("abre o formulário ao clicar em Adicionar colaboração", async () => {
    render(<OSTrabalhos />);

    const button = await screen.findByRole("button", { name: "Adicionar colaboração" });
    fireEvent.click(button);

    expect(screen.getByRole("dialog", { name: "Adicionar colaboração" })).toBeTruthy();
    expect(screen.getByLabelText(/Visualizações/).value).toBe("");
    expect(screen.getByLabelText(/Alcance/).getAttribute("placeholder")).toBe("Informe se disponível");
  });

  it("preenche o que a Meta retorna e salva manualmente somente as métricas ausentes", async () => {
    render(<OSTrabalhos />);
    fireEvent.click(await screen.findByRole("button", { name: "Adicionar colaboração" }));

    fireEvent.change(screen.getByLabelText("Link da publicação *"), {
      target: { value: "https://www.instagram.com/reel/DaNxvEiO4NT/" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buscar dados novamente" }));

    await waitFor(() => expect(screen.getByLabelText(/Curtidas/).value).toBe("42"));
    expect(screen.getByLabelText(/Alcance/).value).toBe("");

    fireEvent.change(screen.getByLabelText(/Alcance/), { target: { value: "321" } });
    fireEvent.change(screen.getByLabelText(/Salvos/), { target: { value: "17" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Adicionar colaboração" }).at(-1));

    await waitFor(() => {
      expect(invokeNextOSBackendFunction).toHaveBeenCalledWith(
        "syncInstagramPortfolio",
        expect.objectContaining({
          operation: "import_collaboration",
          collaboration: expect.objectContaining({
            reach: 321,
            likes: 42,
            saved: 17,
            tipo_vinculo: "colaboracao",
          }),
        }),
      );
    });
  });
});
