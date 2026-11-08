import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CycleClientFileGallery } from "./CycleClientFileGallery";

const piece = {
  id: "piece-1",
  name: "Reel 01",
  title: "Reel 01",
  type: "reels",
  status: "Aguardando cliente",
  statusKey: "aguardando_aprovacao",
  finalUrl: "https://drive.google.com/file/d/file-1/view",
};

const file = {
  id: "file-1",
  pieceId: "piece-1",
  name: "Reel 01.mov",
  mimeType: "video/quicktime",
  url: "https://drive.google.com/file/d/file-1/view",
  thumbnailUrl: "https://example.com/thumb.jpg",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CycleClientFileGallery Drive playback", () => {
  it("opens the matching video directly on Google Drive instead of mounting the Next streaming player", () => {
    const { container } = render(
      <CycleClientFileGallery files={[file]} deliverables={[piece]} portalToken="portal-token" />,
    );

    const link = screen.getByRole("link", { name: "Abrir Reel 01 no Drive" });
    expect(link.getAttribute("href")).toBe("https://drive.google.com/file/d/file-1/view");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(container.querySelector("video")).toBeNull();
  });

  it("does not expose the portal token in the Drive playback URL", () => {
    render(<CycleClientFileGallery files={[file]} deliverables={[piece]} portalToken="secret-portal-token" />);
    const href = screen.getByRole("link", { name: "Abrir Reel 01 no Drive" }).getAttribute("href");
    expect(href).not.toContain("secret-portal-token");
    expect(href).not.toContain("/functions/cycleMedia");
  });

  it("does not turn a non-Drive video URL into an external playback target", () => {
    const unsafePiece = { ...piece, finalUrl: "https://example.com/video.mp4" };
    const unsafeFile = { ...file, url: "https://example.com/video.mp4" };
    render(<CycleClientFileGallery files={[unsafeFile]} deliverables={[unsafePiece]} portalToken="portal-token" />);
    expect(screen.queryByRole("link", { name: "Abrir Reel 01 no Drive" })).toBeNull();
  });

  it("keeps one compact Arquivos button and exposes entregáveis + takes brutos from its menu", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        items: [{
          id: "raw-file-1",
          name: "take-01.mov",
          mimeType: "video/quicktime",
          size: 1024 * 1024,
          isFolder: false,
          folderPath: "Gravação 1",
        }],
      }),
    });

    render(
      <CycleClientFileGallery
        files={[file]}
        deliverables={[piece]}
        folderUrl="https://drive.google.com/drive/folders/deliverables"
        cycleId="cycle-12345678"
        selectedMediaAvailable
        portalToken={"t".repeat(40)}
        portalSession="session-token"
      />,
    );

    const filesButton = screen.getByRole("button", { name: /Arquivos/i });
    expect(filesButton.className).toContain("whitespace-nowrap");
    fireEvent.click(filesButton);

    expect(screen.getByRole("link", { name: /Abrir entregáveis/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Abrir takes brutos/i }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    const requestUrl = String(globalThis.fetch.mock.calls[0][0]);
    expect(requestUrl).toContain("scope=selected");
    expect(requestUrl).toContain("mode=list");
    expect(requestUrl).toContain("cycleId=cycle-12345678");

    expect(await screen.findByText("take-01.mov")).toBeTruthy();
    expect(screen.getByText("Gravação 1")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Baixar take-01.mov" }).getAttribute("href")).toContain("mode=download");
  });
});
