import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: {
    command: vi.fn(),
    getRecord: vi.fn(),
  },
}));

import { authorizedDataService } from "@/services/access/access.service";
import { financeiroService } from "./financeiro.service";

describe("financeiroService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizedDataService.command.mockResolvedValue({ id: "finance-1" });
  });

  it("edita vencimento como update mesmo quando o registro carregado possui arquivado false", async () => {
    await financeiroService.update("finance-1", {
      id: "finance-1",
      empresa_id: "empresa-a",
      arquivado: false,
      created_date: "2026-08-15T00:00:00Z",
      registro_financeiro: "Mensalidade",
      data_vencimento: "2026-11-01",
      status_pagamento: "pendente",
    });

    expect(authorizedDataService.command).toHaveBeenCalledWith("Financeiro", "update", {
      id: "finance-1",
      data: {
        registro_financeiro: "Mensalidade",
        data_vencimento: "2026-11-01",
        status_pagamento: "pendente",
      },
    });
  });

  it("usa comandos explicitos para arquivar e restaurar", async () => {
    await financeiroService.archive("finance-1", "teste");
    await financeiroService.restore("finance-1");

    expect(authorizedDataService.command).toHaveBeenNthCalledWith(1, "Financeiro", "archive", {
      id: "finance-1",
      reason: "teste",
    });
    expect(authorizedDataService.command).toHaveBeenNthCalledWith(2, "Financeiro", "restore", {
      id: "finance-1",
    });
  });
});
