// @ts-nocheck
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OSTrabalhos from "./OSTrabalhos";
import { authorizedDataService } from "@/services/access/access.service";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { atualizarTrabalho } from "@/commands/portfolio/trabalho.commands";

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
            likes: false,
            comments: false,
            saved: false,
            shares: false,
          },
          item: {
            permalink: payload.collaboration.permalink,
            media_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview",
            metricas_origem: "indisponivel",
            metricas_json: JSON.stringify({
              available: {},
              drive: {
                source_url: payload.collaboration.drive_url,
                preview_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview",
              },
            }),
          },
        });
      }
      if (payload?.operation === "import_collaboration") {
        return Promise.resolve({ ok: true, total: 1, connectionMode: "next_meta_app" });
      }
      return Promise.resolve({ ok: true });
    });
  });

  it("salva visibilidade e destaque sem enviar o id como campo editável", async () => {
    authorizedDataService.listResources.mockResolvedValue({
      Trabalho: [{
        id: "case-123",
        nome_do_trabalho: "Maranhão visto do alto",
        cliente_id: "",
        visivel_no_site: false,
        destaque_home: false,
        ordem_exibicao: 2,
      }],
      Cliente: [],
      MidiaPortfolio: [],
    });
    atualizarTrabalho.mockResolvedValue({ ok: true });

    render(<OSTrabalhos />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));

    fireEvent.click(screen.getByLabelText("Visível no site"));
    fireEvent.click(screen.getByLabelText("Destaque na home"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => {
      expect(atualizarTrabalho).toHaveBeenCalledWith(
        "case-123",
        expect.objectContaining({
          visivel_no_site: true,
          destaque_home: true,
          ordem_exibicao: 2,
        }),
      );
    });
    const payload = atualizarTrabalho.mock.calls[0][1];
    expect(payload).not.toHaveProperty("id");
    expect(payload).not.toHaveProperty("created_date");
    expect(payload).not.toHaveProperty("updated_date");
  });

  it("abre o formulário ao clicar em Adicionar colaboração", async () => {
    render(<OSTrabalhos />);

    fireEvent.pointerDown(await screen.findByRole("button", { name: "Mais ações" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const button = await screen.findByRole("menuitem", { name: "Adicionar colaboração" });
    fireEvent.click(button);

    expect(screen.getByRole("dialog", { name: "Adicionar colaboração" })).toBeTruthy();
    expect(screen.getByLabelText(/Visualizações/).value).toBe("");
    expect(screen.getByLabelText(/Alcance/).getAttribute("placeholder")).toBe("Informe se disponível");
    expect(screen.getByLabelText("Link do Instagram (opcional)").value).toBe("");
    expect(screen.getByLabelText("Link público do vídeo no Google Drive *")).toBeTruthy();
  });

  it("aceita Instagram opcional, valida o Drive e salva as métricas manualmente", async () => {
    render(<OSTrabalhos />);
    fireEvent.pointerDown(await screen.findByRole("button", { name: "Mais ações" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Adicionar colaboração" }));

    fireEvent.change(screen.getByLabelText("Link público do vídeo no Google Drive *"), {
      target: { value: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Validar vídeo do Drive" }));

    await waitFor(() => expect(screen.getByTitle("Prévia do vídeo da colaboração")).toBeTruthy());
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
            likes: 0,
            saved: 17,
            tipo_vinculo: "colaboracao",
            origem: "drive",
            permalink: "",
            drive_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing",
            media_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview",
            thumbnail_url: "https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOpQrStUv&sz=w1600",
          }),
        }),
      );
    });
  });
});
