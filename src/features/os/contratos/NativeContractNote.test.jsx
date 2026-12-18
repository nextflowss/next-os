import { afterEach, expect, it, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NativeContractNote } from "./NativeContractNote";

const row = (text, revision = "1", extra = {}) => ({ record: { id: "contract", observacoes: text }, revision, ...extra });
const reply = (json, ok = true) => Promise.resolve({ ok, json: async () => json });
function show(onSaved = vi.fn(), fetch = vi.fn()) {
  vi.stubGlobal("fetch", fetch);
  return render(<NativeContractNote empresaId="org" id="contract" savingRef={{ current: false }} onSaved={onSaved} />);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("edits only the note via the first-party native route, preserving the retry command", async () => {
  const fetch = vi.fn().mockImplementationOnce(() => reply(row("original")))
    .mockRejectedValueOnce(new Error("network")) // Request may have committed.
    .mockImplementationOnce(() => reply(row("editada", "2", { auditRecorded: true })));
  const onSaved = vi.fn();
  show(onSaved, fetch);
  fireEvent.change(await screen.findByLabelText("Observações internas"), { target: { value: "editada" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar observações" }));
  await screen.findByText("Não foi possível confirmar o salvamento. Tente novamente sem alterar o texto.");
  fireEvent.click(screen.getByRole("button", { name: "Salvar observações" }));
  expect((await screen.findByRole("status")).textContent).toBe("Observações salvas.");
  expect(onSaved).toHaveBeenCalledWith("editada");
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(Array(3).fill("/api/v1/native/authorized-data"));
  const [first, retry] = fetch.mock.calls.slice(1).map(([, params]) => JSON.parse(params.body));
  expect(first).toEqual(retry);
  expect(first).toEqual({ operation: "update_contract_internal_note", empresaId: "org", id: "contract",
    expectedRevision: "1", note: "editada", commandId: expect.any(String) });
});

it("hides the editing surface when the release is not available", async () => {
  const fetch = vi.fn(() => reply({ code: "NATIVE_SERVICE_UNAVAILABLE" }, false));
  show(vi.fn(), fetch);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/Salvar observações/)).toBeNull();
});

it("requires explicit refreshed data after a stale version", async () => {
  const fetch = vi.fn().mockImplementationOnce(() => reply(row("original")))
    .mockImplementationOnce(() => reply({ code: "CONTRACT_NOTE_REVISION_CHANGED" }, false))
    .mockImplementationOnce(() => reply(row("outro editor", "2")));
  show(vi.fn(), fetch);
  fireEvent.change(await screen.findByLabelText("Observações internas"), { target: { value: "tentativa" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar observações" }));
  fireEvent.click(await screen.findByRole("button", { name: "Recarregar observações" }));
  expect((await screen.findByLabelText("Observações internas")).value).toBe("outro editor");
});
