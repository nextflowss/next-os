import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NativeContractVersionHistory } from "./NativeContractVersionHistory";

const fx = vi.hoisted(() => ({ admin: true, company: "test-a", list: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ isAdmin: fx.admin, accessProfile: { empresa_id: fx.company }, canPerform: () => true }),
}));
vi.mock("@/services/contratos/contract-document.service", () => ({ contractDocumentService: { listNativeOverview: fx.list } }));
const version = {
  id: "00000000-0000-0000-0000-000000000001", document_version: "v-demo",
  generated_at: "2026-12-12T12:00:00.000Z", status_documento: "emitido",
};
beforeEach(() => { fx.admin = true; fx.company = "test-a"; fx.list.mockReset(); });
afterEach(cleanup);
test("admin can list data but there is no PDF, issuance, receipt or link action", async () => {
  fx.list.mockResolvedValue([version]);
  render(<NativeContractVersionHistory contractId="demo" />);
  expect(await screen.findByText("Versão v-demo")).toBeTruthy();
  expect(fx.list).toHaveBeenCalledWith("test-a", "demo");
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getAllByRole("button").map((button) => button.textContent.trim())).toEqual(["Atualizar versões"]);
});
test("operations can neither see metadata nor issue the request", () => {
  fx.admin = false;
  render(<NativeContractVersionHistory contractId="demo" />);
  expect(screen.queryByLabelText("Histórico de versões do contrato")).toBeNull();
  expect(fx.list).not.toHaveBeenCalled();
});
test("a workspace change clears earlier metadata and handles an unavailable capability", async () => {
  fx.list.mockResolvedValueOnce([version]).mockRejectedValueOnce({ status: 503 });
  const view = render(<NativeContractVersionHistory contractId="demo" />);
  expect(await screen.findByText("Versão v-demo")).toBeTruthy();
  fx.company = "test-b";
  view.rerender(<NativeContractVersionHistory contractId="demo" />);
  expect(screen.queryByText("Versão v-demo")).toBeNull();
  expect(await screen.findByText("Histórico de versões indisponível.")).toBeTruthy();
});
