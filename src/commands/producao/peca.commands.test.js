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
    update: vi.fn(async (_id, patch) => { state.piece = { ...state.piece, ...patch }; return state.piece; }),
    create: vi.fn(),
  },
}));
vi.mock("@/services/producao/production-state.service", () => ({
  attachProductionRecalculation: vi.fn(async (result) => result),
}));

import { atualizarPeca, confirmarAprovacaoPeca } from "./peca.commands";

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
});
