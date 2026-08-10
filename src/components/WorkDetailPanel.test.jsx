import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import WorkDetailPanel from "./WorkDetailPanel";

function renderPanel(media) {
  return render(
    <MemoryRouter>
      <WorkDetailPanel
        work={{
          id: "case-1",
          nome_do_trabalho: "Case Instagram",
          categoria: "Audiovisual",
          capa: "https://example.com/capa.jpg",
          media: [media],
        }}
        onClose={() => {}}
      />
    </MemoryRouter>,
  );
}

describe("WorkDetailPanel", () => {

  it("preserva parágrafos da legenda e não transforma métricas indisponíveis em zero", () => {
    renderPanel({
      id: "media-1",
      tipo_midia: "imagem",
      tipo_vinculo: "proprio",
      media_url: "https://example.com/media.jpg",
      legenda: "Primeiro parágrafo.\n\nSegundo parágrafo.\n#next",
      views: 0,
      reach: 0,
      likes: 10,
      comments: 2,
      saved: 0,
      shares: 0,
      total_interactions: 12,
      metricas_json: JSON.stringify({
        available: {
          views: false,
          reach: false,
          likes: true,
          comments: true,
          saved: false,
          shares: false,
          total_interactions: false,
        },
      }),
    });

    const caption = screen.getByText(/Primeiro parágrafo/);
    expect(caption.className).toContain("whitespace-pre-wrap");
    expect(caption.textContent).toContain("\n\nSegundo parágrafo.");
    expect(screen.getAllByText("—")).toHaveLength(4);
    expect(screen.getByText("12")).toBeTruthy();
  });

  it("exibe a capa e um botão para o Instagram quando a colaboração não tem vídeo reproduzível", () => {
    const { container } = renderPanel({
      id: "collab-1",
      tipo_midia: "video",
      tipo_vinculo: "colaboracao",
      media_url: "",
      thumbnail_url: "https://example.com/reel-cover.jpg",
      permalink: "https://www.instagram.com/reel/DaNxvEiO4NT/",
      legenda: "Reel colaborativo",
      metricas_json: JSON.stringify({ available: {} }),
    });

    const cover = screen.getByAltText("Case Instagram");
    expect(cover.getAttribute("src")).toBe("https://example.com/reel-cover.jpg");
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByRole("link", { name: "Ver este conteúdo no Instagram" }).getAttribute("href"))
      .toBe("https://www.instagram.com/reel/DaNxvEiO4NT/");
  });

  it("reproduz a colaboração pelo player público do Google Drive", () => {
    const { container } = renderPanel({
      id: "collab-drive-1",
      origem: "drive",
      tipo_midia: "video",
      tipo_vinculo: "colaboracao",
      media_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview",
      thumbnail_url: "",
      permalink: "",
      legenda: "Vídeo colaborativo",
      metricas_json: JSON.stringify({ available: {}, drive: { file_id: "1AbCdEfGhIjKlMnOpQrStUv" } }),
    });

    const player = container.querySelector("iframe");
    expect(player).toBeTruthy();
    expect(player.getAttribute("src")).toBe("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview");
    expect(container.querySelector("video")).toBeNull();
  });
});
