import { describe, expect, it } from "vitest";
import { isMultiFilePieceFormat, renameStandardPieceForFormat } from "./piece-format.service";

describe("formato do entregável", () => {
  it("renomeia nomes padrão preservando a numeração", () => {
    expect(renameStandardPieceForFormat("Storytelling 03", "storytelling", "carrossel")).toBe("Carrossel 03");
    expect(renameStandardPieceForFormat("Vídeo 02", "reels", "criativo_campanha")).toBe("Criativo 02");
    expect(renameStandardPieceForFormat("Reel 04", "reels", "storytelling")).toBe("Storytelling 04");
  });

  it("preserva nomes personalizados", () => {
    expect(renameStandardPieceForFormat("Campanha Dia das Mães", "storytelling", "carrossel")).toBe("Campanha Dia das Mães");
  });

  it("considera fotos e carrosséis como entregas de múltiplos arquivos", () => {
    expect(isMultiFilePieceFormat("carrossel")).toBe(true);
    expect(isMultiFilePieceFormat("foto")).toBe(true);
    expect(isMultiFilePieceFormat("video_curto")).toBe(false);
    expect(isMultiFilePieceFormat("arte_estatica")).toBe(false);
    expect(isMultiFilePieceFormat("reels")).toBe(false);
  });
});
