import { describe, expect, it } from "vitest";
import { isAvailableRoteiroTarget, planRoteiroTitleSync } from "./roteiro-title-sync.service";

function piece(id, number, title = "", extra = {}) {
  return {
    id,
    nome_peca: `Vídeo ${String(number).padStart(2, "0")}`,
    tipo_de_peca: "reels",
    ordem_da_peca: number,
    tema_titulo: title,
    legenda_pronta: "",
    arquivado: false,
    ...extra,
  };
}

describe("planRoteiroTitleSync", () => {
  it("mapeia Vídeo 1, 2 e 3 para os entregáveis numerados do ciclo", () => {
    const result = planRoteiroTitleSync(
      [piece("p1", 1), piece("p2", 2), piece("p3", 3), piece("p4", 4)],
      [
        { num: 1, titulo: "Toda evolução vale" },
        { num: 2, titulo: "Dessa vez você não vai parar" },
        { num: 3, titulo: "Como entrar no Projeto Verão" },
      ],
    );

    expect(result.updates).toEqual([
      expect.objectContaining({ pieceId: "p1", title: "Toda evolução vale" }),
      expect.objectContaining({ pieceId: "p2", title: "Dessa vez você não vai parar" }),
      expect.objectContaining({ pieceId: "p3", title: "Como entrar no Projeto Verão" }),
    ]);
    expect(result.preserved).toHaveLength(0);
    expect(result.missing).toHaveLength(0);
    expect(result.associations).toEqual([
      expect.objectContaining({ pieceId: "p1", videoNumber: 1 }),
      expect.objectContaining({ pieceId: "p2", videoNumber: 2 }),
      expect.objectContaining({ pieceId: "p3", videoNumber: 3 }),
    ]);
  });

  it("preserva tema preenchido manualmente e só preenche campos vazios", () => {
    const result = planRoteiroTitleSync(
      [piece("p1", 1, "Título manual"), piece("p2", 2)],
      [
        { numero: 1, titulo: "Título novo da IA" },
        { numero: 2, titulo: "Título automático" },
      ],
    );

    expect(result.preserved).toEqual([
      expect.objectContaining({ pieceId: "p1", currentTitle: "Título manual", title: "Título novo da IA" }),
    ]);
    expect(result.updates).toEqual([
      expect.objectContaining({ pieceId: "p2", title: "Título automático" }),
    ]);
  });

  it("ignora entregável arquivado e mantém correspondência pelo número do vídeo", () => {
    const result = planRoteiroTitleSync(
      [piece("old", 1, "", { arquivado: true }), piece("current", 1)],
      [{ num: 1, titulo: "Título válido" }],
    );

    expect(result.updates).toEqual([
      expect.objectContaining({ pieceId: "current", title: "Título válido" }),
    ]);
  });

  it("sincroniza a legenda do roteiro quando legenda_pronta está vazia", () => {
    const result = planRoteiroTitleSync(
      [piece("p1", 1)],
      [{ num: 1, titulo: "Título", legenda: "Legenda pronta para publicar ✨" }],
    );

    expect(result.captionUpdates).toEqual([
      expect.objectContaining({ pieceId: "p1", caption: "Legenda pronta para publicar ✨" }),
    ]);
    expect(result.captionPreserved).toHaveLength(0);
  });

  it("preserva legenda revisada manualmente", () => {
    const result = planRoteiroTitleSync(
      [piece("p1", 1, "", { legenda_pronta: "Legenda revisada pela equipe" })],
      [{ num: 1, legenda: "Nova legenda da IA" }],
    );

    expect(result.captionUpdates).toHaveLength(0);
    expect(result.captionPreserved).toEqual([
      expect.objectContaining({ pieceId: "p1", currentCaption: "Legenda revisada pela equipe", caption: "Nova legenda da IA" }),
    ]);
  });

  it("inclui Stories na associação em lote de roteiros", () => {
    const result = planRoteiroTitleSync(
      [piece("p1", 1, "", { tipo_de_peca: "stories", nome_peca: "Story 01" })],
      [{ num: 1, titulo: "Story de apoio" }],
    );

    expect(result.associations).toEqual([
      expect.objectContaining({ pieceId: "p1", videoNumber: 1 }),
    ]);
    expect(result.updates).toEqual([
      expect.objectContaining({ pieceId: "p1", title: "Story de apoio" }),
    ]);
  });

  it("não usa conteúdo já produzido nem roteiro externo como alvo de novo pacote", () => {
    expect(isAvailableRoteiroTarget(piece("published", 1, "", { status_da_peca: "publicado", publicado: true }), "chat-new")).toBe(false);
    expect(isAvailableRoteiroTarget(piece("approved", 2, "", { status_da_peca: "aprovado" }), "chat-new")).toBe(false);
    expect(isAvailableRoteiroTarget(piece("review", 3, "", { status_da_peca: "aguardando_aprovacao" }), "chat-new")).toBe(false);
    expect(isAvailableRoteiroTarget(piece("final", 4, "", { status_da_peca: "producao", link_do_arquivo: "https://drive.google.com/file/d/final/view" }), "chat-new")).toBe(false);
    expect(isAvailableRoteiroTarget(piece("external", 5, "", { status_roteiro: "gerado", roteiro_drive_url: "https://drive.google.com/file/d/x/view" }), "chat-new")).toBe(false);
    expect(isAvailableRoteiroTarget(piece("free", 6), "chat-new")).toBe(true);
  });

  it("permite atualizar um roteiro já vinculado à mesma conversa enquanto não foi publicado", () => {
    expect(isAvailableRoteiroTarget(piece("same", 1, "", {
      status_roteiro: "gerado",
      roteiro_conversa_id: "chat-1",
      status_da_peca: "producao",
    }), "chat-1")).toBe(true);
  });
});
