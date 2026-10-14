import { describe, expect, it } from "vitest";
import { hasFinalDeliverableFile } from "../../../base44/shared/production-final-file.ts";

describe("sinal de entrega final para aprovação automática", () => {
  it("considera vídeo final enviado ao Drive", () => {
    expect(hasFinalDeliverableFile({ link_do_arquivo: "https://drive.google.com/file/d/reel03/view" })).toBe(true);
  });
  it("considera link externo válido de arquivo final", () => {
    expect(hasFinalDeliverableFile({ link_do_arquivo: "https://example.com/reel03.mp4" })).toBe(true);
  });
  it("não confunde link de brutos com entrega final", () => {
    expect(hasFinalDeliverableFile({ link_brutos: "https://drive.google.com/file/d/raw/view" })).toBe(false);
  });
  it("não confunde PDF de roteiro com entrega final", () => {
    expect(hasFinalDeliverableFile({ roteiro_drive_url: "https://drive.google.com/file/d/roteiro/view" })).toBe(false);
  });
  it.each(["", " ", "texto invalido", "javascript:alert(1)"])("ignora arquivo final não confirmado (%s)", (link) => {
    expect(hasFinalDeliverableFile({ link_do_arquivo: link })).toBe(false);
  });
});
