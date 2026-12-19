import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ metadata: vi.fn(), close: vi.fn(), saved: vi.fn() }));
vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: { nativeCatalogDraftMetadata: mocks.metadata },
}));
vi.mock("@/services/access/operational-cache", () => ({
  getOperationalAccessScope: () => "reviewed-scope",
}));

import { NativeCatalogDraftModal } from "./NativeCatalogDraftModal.jsx";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.metadata.mockResolvedValue({ record: { id: "item", especificacao: "Anterior", resumo_comercial: "" }, revision: "3" });
});
afterEach(cleanup);

async function openAndEdit() {
  render(<NativeCatalogDraftModal empresaId="empresa" itemId="item" onClose={mocks.close} onSaved={mocks.saved} />);
  const field = await screen.findByRole("textbox", { name: "Especificação" });
  await waitFor(() => expect(field.value).toBe("Anterior"));
  fireEvent.change(field, { target: { value: "Revisada" } });
  return screen.getByRole("button", { name: "Salvar" });
}

describe("edição autorizada dos rascunhos privados do Catálogo", () => {
  it.each(["CATALOG_DRAFT_SCOPE_CHANGED", "CATALOG_DRAFT_REVIEW_REQUIRED", "FORBIDDEN"])(
    "não insiste em autorização encerrada (%s)",
    async (code) => {
      const button = await openAndEdit();
      mocks.metadata.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
      fireEvent.click(button);
      await screen.findByRole("alert");
      expect(screen.queryByRole("textbox", { name: "Especificação" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Recarregar rascunho" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
      expect(mocks.metadata).toHaveBeenCalledTimes(2);
      expect(mocks.saved).not.toHaveBeenCalled();
    },
  );

  it("repete uma confirmação incerta com a mesma referência e não duplica a intenção", async () => {
    const button = await openAndEdit();
    mocks.metadata.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(button);
    await screen.findByRole("alert");
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mocks.saved).toHaveBeenCalledTimes(1));
    expect(mocks.metadata.mock.calls[1][0].command).toEqual(mocks.metadata.mock.calls[2][0].command);
  });
});
