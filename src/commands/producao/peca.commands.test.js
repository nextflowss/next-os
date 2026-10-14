import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ piece: null }));
vi.mock("@/services/auditoria/auditoria.service", () => ({
  auditoriaService: { appendEntityEvent: vi.fn(async () => ({ id: "event-1" })) },
  createAuditContext: (options = {}) => ({ origem: options.origem || "usuario", correlationId: "correlation-1", causationId: "" }),
  getAvailableUserIdentifier: vi.fn(async () => "user-1"),
}));
vi.mock("@/services/producao/peca.service", () => ({
  pecaService: {
    getById: vi.fn(async () => state.piece),
    listByCycle: vi.fn(async () => [state.piece]),
    update: vi.fn(async (_id, patch) => { state.piece = { ...state.piece, ...patch }; return state.piece; }),
    create: vi.fn(),
  },
}));
vi.mock("@/services/producao/production-state.service", () => ({
  attachProductionRecalculation: vi.fn(async (result) => result),
}));

import { atualizarPeca, confirmarAprovacaoPeca, sincronizarTitulosRoteiroDoCiclo, vincularPdfProducaoRoteiroAoPacote } from "./peca.commands";

describe("status manual da peça", () => {
  beforeEach(() => {
    state.piece = {
      id: "piece-1", nome_peca: "Peça", cliente_id: "client-1", ciclo_mensal_id: "cycle-1",
      tipo_de_peca: "reels", prazo: "2027-04-30", responsavel_id: "access-1",
      status_da_peca: "briefing", publicado: false, link_do_arquivo: "https://drive.example/final.mp4",
    };
  });

  it("normaliza legado sem criar override e ativa override em mudança manual real", async () => {
    const migrated = await atualizarPeca("piece-1", { status_da_peca: "producao" });
    expect(migrated.success).toBe(true);
    expect(state.piece).toMatchObject({ status_da_peca: "producao", publicado: false });
    expect(state.piece.status_override_ativo).not.toBe(true);

    state.piece = { ...state.piece, status_da_peca: "aguardando_aprovacao", status_override_ativo: false };
    const result = await atualizarPeca("piece-1", { status_da_peca: "producao" });
    expect(result.success).toBe(true);
    expect(state.piece).toMatchObject({ status_da_peca: "producao", status_source: "manual", status_override_ativo: true, publicado: false });
  });

  it("aprovação humana é gate, não override acidental", async () => {
    const result = await confirmarAprovacaoPeca("piece-1");
    expect(result.success).toBe(true);
    expect(state.piece).toMatchObject({ status_da_peca: "aprovado", status_source: "manual", status_override_ativo: false });
  });

  it("Central IA não confirma aprovação", async () => {
    const result = await atualizarPeca("piece-1", { status_da_peca: "aprovado" }, { origem: "central_ia" });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe("HUMAN_CONFIRMATION_REQUIRED");
    expect(state.piece.status_da_peca).toBe("briefing");
  });

  it("não sobrescreve o status automático ao atualizar somente a legenda", async () => {
    state.piece = {
      ...state.piece, status_da_peca: "aguardando_aprovacao",
      status_source: "automatico", status_override_ativo: false,
    };
    const result = await atualizarPeca("piece-1", { legenda_pronta: "Legenda do Reel 03" });
    expect(result.success).toBe(true);
    expect(state.piece).toMatchObject({
      legenda_pronta: "Legenda do Reel 03",
      status_da_peca: "aguardando_aprovacao",
      status_source: "automatico",
      status_override_ativo: false,
      publicado: false,
    });
  });

  it("não reabre status humano aprovado ao trocar a referência", async () => {
    state.piece = {
      ...state.piece, status_da_peca: "aprovado", status_source: "manual",
      status_override_ativo: false,
    };
    const result = await atualizarPeca("piece-1", { responsavel_id: "access-2" });
    expect(result.success).toBe(true);
    expect(state.piece).toMatchObject({
      responsavel_id: "access-2",
      status_da_peca: "aprovado",
      status_source: "manual",
      status_override_ativo: false,
    });
  });

  it("recupera a legenda aprovada em Reel já entregue sem mudar status nem arquivo", async () => {
    state.piece = {
      ...state.piece,
      nome_peca: "Reel 03",
      ordem_da_peca: 3,
      tipo_de_peca: "reels",
      tema_titulo: "Título revisado pela equipe",
      legenda_pronta: "",
      status_da_peca: "aguardando_aprovacao",
      status_override_ativo: false,
      link_do_arquivo: "https://drive.google.com/file/d/reel03/view",
    };
    const result = await sincronizarTitulosRoteiroDoCiclo("cycle-1", [
      { num: 3, titulo: "Novo título gerado", legenda: "Legenda aprovada do vídeo 03." },
    ], "chat-1");
    expect(result.captionsUpdated).toBe(1);
    expect(state.piece).toMatchObject({
      legenda_pronta: "Legenda aprovada do vídeo 03.",
      tema_titulo: "Título revisado pela equipe",
      status_da_peca: "aguardando_aprovacao",
      status_override_ativo: false,
      link_do_arquivo: "https://drive.google.com/file/d/reel03/view",
      roteiro_conversa_id: "chat-1",
    });
  });

  it("vincula o PDF de Produção do pacote ao entregável já associado internamente", async () => {
    state.piece = {
      ...state.piece,
      status_da_peca: "producao",
      roteiro_conversa_id: "chat-package",
    };

    const result = await vincularPdfProducaoRoteiroAoPacote("cycle-1", "chat-package", {
      webViewLink: "https://drive.google.com/file/d/pdf-production/view",
      fileId: "pdf-production",
      savedAt: "2026-09-27T19:00:00.000Z",
    });

    expect(result).toEqual({ updated: 1 });
    expect(state.piece).toMatchObject({
      roteiro_drive_url: "https://drive.google.com/file/d/pdf-production/view",
      roteiro_drive_file_id: "pdf-production",
      roteiro_drive_saved_at: "2026-09-27T19:00:00.000Z",
    });
  });
});
