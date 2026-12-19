import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/services/base44/function-gateway", () => ({ invokeNextOSBackendFunction: mocks.invoke }));
import { NativeProjectPieceMetadata, canOpenNativePieceMetadata } from "./NativeProjectPieceMetadata";
const snapshot = { revision:"1",record:{ id:"photo",tema_titulo:"Original",legenda_pronta:"Legenda" } };
beforeEach(() => { mocks.invoke.mockReset(); });
afterEach(cleanup);
const renderModal = (onSaved = vi.fn()) => render(<NativeProjectPieceMetadata empresaId="company-a" pieceId="photo" onClose={vi.fn()} onSaved={onSaved} />);
it("oferece edição restrita só para peça inicial de projeto, não ciclo ou peça aprovada", () => {
  const piece = { projeto_id:"project",arquivado:false,publicado:false,status_da_peca:"producao" };
  expect(canOpenNativePieceMetadata(piece)).toBe(true);
  expect(canOpenNativePieceMetadata({...piece,ciclo_mensal_id:"cycle"})).toBe(false);
  expect(canOpenNativePieceMetadata({...piece,status_da_peca:"aprovado"})).toBe(false);
});
it("reenvia somente a revisão e a alteração com a mesma chave, e confirma só pelo servidor", async () => {
  mocks.invoke.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error("Sem resposta"))
    .mockResolvedValueOnce({ ...snapshot, revision:"2", record:{...snapshot.record,tema_titulo:"Novo"}, auditRecorded:true });
  const done = vi.fn();
  renderModal(done);
  fireEvent.change(await screen.findByRole("textbox", {name:"Tema / título"}), {target:{value:"Novo"}});
  fireEvent.click(screen.getByRole("button",{name:"Salvar tema e legenda"}));
  await screen.findByRole("alert");
  expect(done).not.toHaveBeenCalled();
  const first = mocks.invoke.mock.calls[1][1];
  expect(first).toEqual({ operation:"update_project_piece_metadata",empresaId:"company-a",id:"photo",expectedRevision:"1",
    commandId:expect.any(String),data:{tema_titulo:"Novo"} });
  fireEvent.click(screen.getByRole("button",{name:"Salvar tema e legenda"}));
  await waitFor(() => expect(done).toHaveBeenCalledWith({...snapshot.record,tema_titulo:"Novo"}));
  expect(mocks.invoke.mock.calls[2][1]).toEqual(first);
});
it("bloqueia salvamento desatualizado até recarregar; gate fechado não oferece formulário", async () => {
  mocks.invoke.mockResolvedValueOnce(snapshot)
    .mockRejectedValueOnce(Object.assign(new Error("Conflito"),{code:"PIECE_REVISION_CHANGED"}))
    .mockRejectedValueOnce(new Error("Gate desligado"));
  renderModal();
  fireEvent.change(await screen.findByRole("textbox", {name:"Tema / título"}), {target:{value:"Novo"}});
  fireEvent.click(screen.getByRole("button",{name:"Salvar tema e legenda"}));
  expect((await screen.findByRole("alert")).textContent).toMatch(/O entregável mudou/);
  expect(screen.getByRole("button",{name:"Salvar tema e legenda"}).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Recarregar dados"}));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/não está disponível/));
  expect(screen.queryByRole("textbox")).toBeNull();
});
