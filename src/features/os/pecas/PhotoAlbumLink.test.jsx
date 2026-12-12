import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ discover: vi.fn(), empresaId: "empresa-a" }));
vi.mock("@/services/drive/drive.service", () => ({ driveService: { discoverPhotoAlbum: mocks.discover } }));
vi.mock("@/security/access-session", () => ({ getCurrentAccessProfile: () => ({ empresa_id: mocks.empresaId }) }));
import { PhotoAlbumLink, photoAlbumHref } from "./PhotoAlbumLink";
const href = "https://drive.google.com/drive/folders/album-1";
beforeEach(() => { mocks.discover.mockReset(); mocks.empresaId = "empresa-a"; });
afterEach(cleanup);
describe("álbum de fotos externo", () => {
  it("abre o álbum encontrado mesmo sem upload ou link salvo antes", async () => {
    mocks.discover.mockResolvedValue({ found: true, linked: true, webViewLink: href });
    const linked = vi.fn();
    render(<PhotoAlbumLink pieceId="piece-1" empresaId="empresa-a" canDiscover onLinked={linked} />);
    expect((await screen.findByRole("link", { name: "Abrir álbum" })).getAttribute("href")).toBe(href);
    expect(mocks.discover).toHaveBeenCalledWith({ pecaId: "piece-1", empresaId: "empresa-a" });
    expect(linked).toHaveBeenCalledWith(href, expect.objectContaining({ linked: true }));
  });
  it("verifica novamente ao voltar do Drive quando a pasta ganha fotos", async () => {
    mocks.discover.mockResolvedValueOnce({ found: false, state: "empty" }).mockResolvedValueOnce({ found: true, linked: true, webViewLink: href });
    render(<PhotoAlbumLink pieceId="piece-1" empresaId="empresa-a" canDiscover />);
    await screen.findByText("Nenhuma foto encontrada na pasta final.");
    expect(screen.queryByRole("link", { name: "Abrir álbum" })).toBeNull();
    fireEvent(window, new Event("focus"));
    expect((await screen.findByRole("link", { name: "Abrir álbum" })).getAttribute("href")).toBe(href);
  });
  it("não abre arquivo de foto isolada, domínio falso ou pasta ambígua", async () => {
    expect(photoAlbumHref("https://drive.google.com/file/d/photo/view")).toBe("");
    expect(photoAlbumHref("https://fakedrive.google.com/drive/folders/album")).toBe("");
    expect(photoAlbumHref("javascript:alert(1)")).toBe("");
    mocks.discover.mockResolvedValue({ found: false, state: "ambiguous" });
    render(<PhotoAlbumLink pieceId="piece-1" empresaId="empresa-a" canDiscover linkedUrl="https://drive.google.com/file/d/photo/view" />);
    await screen.findByText("Mais de um álbum possível. Confira a pasta de entregáveis.");
    expect(screen.queryByRole("link", { name: "Abrir álbum" })).toBeNull();
  });
  it("mantém links de pastas existentes e não consulta sem permissão", () => {
    const { rerender } = render(<PhotoAlbumLink pieceId="piece-1" linkedUrl={href} />);
    expect(screen.getByRole("link", { name: "Abrir álbum" }).getAttribute("href")).toBe(href);
    rerender(<PhotoAlbumLink pieceId="piece-2" />);
    expect(screen.queryByRole("link", { name: "Abrir álbum" })).toBeNull();
    expect(mocks.discover).not.toHaveBeenCalled();
  });
  it("ignora descoberta que termina após trocar de empresa", async () => {
    let complete;
    mocks.discover.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    const linked = vi.fn();
    render(<PhotoAlbumLink pieceId="piece-1" empresaId="empresa-a" canDiscover onLinked={linked} />);
    await waitFor(() => expect(complete).toBeDefined());
    mocks.empresaId = "empresa-b";
    complete({ found: true, linked: true, webViewLink: href });
    await waitFor(() => expect(linked).not.toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: "Abrir álbum" })).toBeNull();
  });
});

it("reconta um album vinculado e exibe a quantidade real de imagens", async () => {
  mocks.discover.mockResolvedValue({ found: true, linked: true, webViewLink: href, imageCount: 21, completedCount: 15 });
  const linked = vi.fn();
  render(<PhotoAlbumLink pieceId="piece-1" empresaId="empresa-a" canDiscover linkedUrl={href} onLinked={linked} />);
  expect(await screen.findByText("21 imagens no álbum")).toBeTruthy();
  expect(linked).toHaveBeenCalledWith(href, expect.objectContaining({ completedCount: 15, imageCount: 21 }));
  mocks.discover.mockResolvedValue({ found: true, linked: true, webViewLink: href, imageCount: 7, completedCount: 7 });
  fireEvent.click(screen.getByRole("button", { name: "Atualizar contagem de fotos" }));
  expect(await screen.findByText("7 imagens no álbum")).toBeTruthy();
});
