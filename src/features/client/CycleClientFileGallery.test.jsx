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

  it("keeps one compact Arquivos button and exposes direct Drive links for entregáveis and takes brutos", () => {
    render(
      <CycleClientFileGallery
        files={[file]}
        deliverables={[piece]}
        folderUrl="https://drive.google.com/drive/folders/deliverables"
        selectedMediaFolderUrl="https://drive.google.com/drive/folders/raw-folder"
        portalToken={"t".repeat(40)}
        portalSession="session-token"
      />,
    );

    const filesButton = screen.getByRole("button", { name: /Arquivos/i });
    expect(filesButton.className).toContain("whitespace-nowrap");
    fireEvent.click(filesButton);

    expect(screen.getByRole("link", { name: /Abrir entregáveis/i }).getAttribute("href")).toBe("https://drive.google.com/drive/folders/deliverables");
    expect(screen.getByRole("link", { name: /Abrir takes brutos/i }).getAttribute("href")).toBe("https://drive.google.com/drive/folders/raw-folder");
  });
});
