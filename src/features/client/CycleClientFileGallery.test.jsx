import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("CycleClientFileGallery video player", () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("mounts a native video directly without depending on a service worker", async () => {
    const { container } = render(
      <CycleClientFileGallery
        files={[file]}
        deliverables={[piece]}
        portalToken="portal-token"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Visualizar Reel 01" }));

    const video = container.querySelector("video");
    expect(video).toBeTruthy();
    expect(video.getAttribute("src")).toContain("/functions/cycleMedia?");
    expect(video.getAttribute("src")).toContain("pieceId=piece-1");
    expect(video.getAttribute("src")).toContain("token=portal-token");
    expect(video.autoplay).toBe(true);
    expect(video.playsInline).toBe(true);
  });

  it("keeps slow startup in loading state instead of showing a false error after 8 seconds", async () => {
    vi.useFakeTimers();
    HTMLMediaElement.prototype.play.mockImplementation(() => new Promise(() => {}));
    render(
      <CycleClientFileGallery
        files={[file]}
        deliverables={[piece]}
        portalToken="portal-token"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Visualizar Reel 01" }));

    await act(async () => {
      vi.advanceTimersByTime(8100);
    });

    expect(screen.getByText("Ainda carregando o vídeo...")).toBeTruthy();
    expect(screen.queryByText("Não foi possível reproduzir agora.")).toBeNull();
  });

  it("surfaces a play affordance when the browser rejects autoplay", async () => {
    HTMLMediaElement.prototype.play.mockRejectedValueOnce(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));

    render(
      <CycleClientFileGallery
        files={[file]}
        deliverables={[piece]}
        portalToken="portal-token"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Visualizar Reel 01" }));

    await act(async () => Promise.resolve());
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });
});
