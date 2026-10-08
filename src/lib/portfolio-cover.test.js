import { describe, expect, it } from "vitest";
import { getAutomaticWorkCover, getMediaCoverUrl } from "./portfolio-cover";

describe("capas de portfolio", () => {
  it("prioriza a miniatura estavel sobre o link temporario do Instagram", () => {
    expect(getMediaCoverUrl({
      origem: "instagram", tipo_midia: "video",
      media_url: "https://instagram.example/video.mp4",
      thumbnail_url: "https://instagram.example/temporary.jpg",
      thumbnail_storage_url: "https://base44.app/files/permanent.jpg",
    })).toBe("https://base44.app/files/permanent.jpg");
  });

  it("usa thumbnail do Drive sem tentar mostrar o video como imagem", () => {
    const media = { origem: "drive", tipo_midia: "video", media_url: "https://drive.google.com/file/d/123456789012345/view" };
    expect(getMediaCoverUrl(media)).toContain("drive.google.com/thumbnail?");
    expect(getMediaCoverUrl({ tipo_midia: "video", media_url: "https://site.example/video.mp4" })).toBe("");
  });

  it("seleciona a miniatura visivel, respeita destaque e ignora videos sem capa", () => {
    const media = [
      { trabalho_id: "case-1", visivel_no_site: true, ordem_exibicao: 1, tipo_midia: "video", media_url: "https://site.example/video.mp4" },
      { trabalho_id: "case-1", visivel_no_site: true, ordem_exibicao: 2, thumbnail_storage_url: "https://site.example/stable.jpg" },
      { trabalho_id: "case-1", visivel_no_site: false, destaque: true, thumbnail_storage_url: "https://site.example/hidden.jpg" },
      { trabalho_id: "case-2", visivel_no_site: true, thumbnail_storage_url: "https://site.example/another.jpg" },
    ];
    expect(getAutomaticWorkCover("case-1", media)).toBe("https://site.example/stable.jpg");
    expect(getAutomaticWorkCover("case-2", media)).toBe("https://site.example/another.jpg");
  });
});
