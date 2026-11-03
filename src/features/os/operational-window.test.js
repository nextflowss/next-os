import { describe, expect, it } from "vitest";
import {
  OPERATIONAL_WINDOW_KEY,
  operationalWindowStart,
  cycleInOperationalWindow,
  taskInOperationalWindow,
  pieceInOperationalWindow,
} from "./operational-window";

describe("janela operacional de 30 dias", () => {
  const today = "2026-11-03";

  it("usa 30 dias corridos incluindo hoje", () => {
    expect(OPERATIONAL_WINDOW_KEY).toBe("30d");
    expect(operationalWindowStart(today)).toBe("2026-10-05");
  });

  it("mantem ciclo anterior visivel enquanto estiver em andamento", () => {
    const ciclo = {
      id: "out-nov",
      mes_referencia: "2026-10",
      prazo_do_mes: "2026-11-18",
      status_do_ciclo: "em_andamento",
    };
    expect(cycleInOperationalWindow(ciclo, today)).toBe(true);
  });

  it("mantem tarefa e entregavel abertos mesmo se o prazo for anterior a janela", () => {
    expect(taskInOperationalWindow({ status: "em_andamento", prazo: "2026-09-20" }, { today })).toBe(true);
    expect(pieceInOperationalWindow({ status_da_peca: "producao", prazo: "2026-09-20" }, { today })).toBe(true);
  });

  it("remove historico concluido antigo da visao padrao", () => {
    expect(taskInOperationalWindow({ status: "concluida", data_conclusao: "2026-09-20", prazo: "2026-09-20" }, { today })).toBe(false);
    expect(pieceInOperationalWindow({ status_da_peca: "publicado", data_publicacao_real: "2026-09-20" }, { today })).toBe(false);
  });

  it("inclui concluidos/publicados recentes na janela", () => {
    expect(taskInOperationalWindow({ status: "concluida", data_conclusao: "2026-10-20" }, { today })).toBe(true);
    expect(pieceInOperationalWindow({ status_da_peca: "publicado", data_publicacao_real: "2026-10-20" }, { today })).toBe(true);
  });
});
