import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { ClienteDuplicateMarker } from "./ClienteDuplicateMarker";

const { marker } = vi.hoisted(() => ({ marker: vi.fn() }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: { crmDuplicateMarker: marker } }));

const clientId = "crm-fixture";
const current = { clientId, value: false, revision: "1" };
function mount() {
  const qc = new QueryClient();
  render(<QueryClientProvider client={qc}><ClienteDuplicateMarker empresaId="empresa-fixture" clientId={clientId} /></QueryClientProvider>);
  return qc;
}

describe("marcador original de possível duplicidade", () => {
  beforeEach(() => marker.mockReset());

  it("reuses the same intent after missing response and does not show success until the receipt", async () => {
    marker.mockResolvedValueOnce(current).mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ clientId, value: true, revision: "2", recordedRevision: "2", replayed: true });
    mount();
    const toggle = await screen.findByRole("button", { name: "Marcar possível duplicidade" });
    fireEvent.click(toggle);
    expect(await screen.findByText(/Gravação não confirmada/)).toBeTruthy();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText("Marcador atualizado.")).toBeNull();
    fireEvent.click(toggle);
    expect((await screen.findByRole("button", { name: "Remover marca de duplicidade" })).getAttribute("aria-pressed")).toBe("true");
    expect(marker.mock.calls[1]).toEqual(marker.mock.calls[2]);
    expect(marker.mock.calls[2][2]).toEqual({ value: true, expectedRevision: "1", commandId: expect.any(String) });
  });

  it("reconciles stale state before permitting an independent change", async () => {
    marker.mockResolvedValueOnce(current)
      .mockRejectedValueOnce(new Error("stale"))
      .mockResolvedValueOnce({ clientId, value: true, revision: "7" })
      .mockResolvedValueOnce({ clientId, value: false, revision: "8", recordedRevision: "8", replayed: false });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Marcar possível duplicidade" }));
    fireEvent.click(await screen.findByRole("button", { name: "Conferir estado atual" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remover marca de duplicidade" }));
    await waitFor(() => expect(marker.mock.calls.at(-1)[2]).toEqual({ value: false, expectedRevision: "7", commandId: expect.any(String) }));
    expect(marker.mock.calls[1][2].commandId).not.toBe(marker.mock.calls[3][2].commandId);
    await act(async () => {});
  });
});
