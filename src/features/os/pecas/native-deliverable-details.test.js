import { describe, expect, it } from "vitest";
import { buildNativeDeliveryDetails, deliverableCycleHistoryRoute, nativeDeliveryPiece } from "./native-deliverable-details";

const piece = {
  id: "p1", empresa_id: "t1", cliente_id: "cl1", ciclo_mensal_id: "c1", projeto_id: "pr1",
  tipo_de_peca: "foto", nome_peca: "Álbum", tema_titulo: "Pauta", status_da_peca: "aprovado",
  quantidade_total: 15, quantidade_concluida: 5, prazo: "2026-12-20",
  link_do_arquivo: "https://drive.google.com/drive/folders/private", link_aprovacao: "https://portal.invalid/private",
};

describe("consulta nativa de entregáveis", () => {
  it("reaproveita vínculos confirmados e projeta o álbum sem URL ou promessa de acesso", () => {
    const details = buildNativeDeliveryDetails({
      piece, empresaId: "t1", cycle: { id: "c1", cliente_id: "cl1", nome_ciclo: "Dezembro" },
      project: { id: "pr1", cliente_id: "cl1", titulo: "Projeto A" }, client: { id: "cl1", nome: "Cliente A" },
      responsibleName: "Produção",
    });
    expect(details).toMatchObject({
      title: "Álbum", topic: "Pauta", client: "Cliente A", cycle: "Dezembro", project: "Projeto A",
      status: "Aprovado", dueDate: "20/12/2026", progress: "15 fotos · 5 concluídas",
      hasFileReference: true, historyPath: "/os/roteiros?ciclo=c1",
    });
    expect(JSON.stringify(details)).not.toMatch(/drive\.google|portal\.invalid|https:/);
  });

  it("não abre seleção ambígua, de outro workspace ou de ciclo/projeto incompatível", () => {
    expect(nativeDeliveryPiece([piece], { empresaId: "t1", id: "p1", cycleId: "c1", projectId: "pr1" })).toBe(piece);
    expect(nativeDeliveryPiece([piece], { empresaId: "t2", id: "p1" })).toBeNull();
    expect(nativeDeliveryPiece([piece], { empresaId: "t1", id: "p1", projectId: "pr2" })).toBeNull();
    expect(nativeDeliveryPiece([piece, piece], { empresaId: "t1", id: "p1" })).toBeNull();
    expect(deliverableCycleHistoryRoute("c1?redirect=example")).toBe("");
  });

  it("ignora relações conflitantes e dados de arquivo não confirmados", () => {
    const details = buildNativeDeliveryDetails({
      piece: { ...piece, status_da_peca: "", link_do_arquivo: "javascript:void(0)" }, empresaId: "t1",
      cycle: { id: "c1", cliente_id: "cl2", nome_ciclo: "Não mostrar" },
      project: { id: "pr1", empresa_id: "t2", titulo: "Outro tenant" },
    });
    expect(details).toMatchObject({ cycle: "", project: "", client: "", historyPath: "", hasFileReference: false, status: "Não confirmado" });
  });
});

