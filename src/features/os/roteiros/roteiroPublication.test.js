import { beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
const mocks = vi.hoisted(() => ({
  uploadPrivate: vi.fn(), invoke: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: { integrations: { Core: { UploadPrivateFile: mocks.uploadPrivate } }, functions: { invoke: mocks.invoke } },
}));
import { queueRoteiroPublication, readRoteiroPublication, lastRoteiroPublicationJob } from "./roteiroPublication";

describe("Fila persistente de publicacao", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(globalThis.crypto, "subtle", {configurable:true,value:webcrypto.subtle});
    let count = 0;
    mocks.uploadPrivate.mockImplementation(async () => ({file_uri:`private://uploaded/${++count}.pdf`}));
    mocks.invoke.mockImplementation(async (_name,payload) => ({
      data: payload.action === "status" ? {ok:true,status:"processing",stage:"Salvando no Drive"} : {ok:true,queued:true,jobId:"job-1",status:"pending"},
    }));
  });
  it("prepara dois PDFs privados e aguarda somente o registro da fila", async () => {
    const buildPdf = vi.fn(async (role) => ({fileRole:role,fileName:`${role}.pdf`,blob:new Blob(["%PDF-mock"],{type:"application/pdf"})}));
    const result = await queueRoteiroPublication({
      conversaId:"chat-1",clienteId:"client-1",cicloId:"cycle-1",geracaoId:"generation-1",
      videos:[{num:1,titulo:"Video 1"}],marker:"__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:teste",clientName:"Cliente",
      buildPdf,
    });
    expect(result.jobId).toBe("job-1");
    expect(mocks.uploadPrivate).toHaveBeenCalledTimes(2);
    const payload=mocks.invoke.mock.calls[0][1];
    expect(payload.action).toBe("enqueue");
    expect(payload.clientSource).toMatch(/^private:\/\//);
    expect(payload.productionSource).toMatch(/^private:\/\//);
    expect(payload.jobKey).toMatch(/^[a-f0-9]{64}$/);
    expect(lastRoteiroPublicationJob("chat-1")).toBe("job-1");
    expect((await readRoteiroPublication("job-1")).status).toBe("processing");
  });
  it("recupera 503 no armazenamento e no registro da fila, sem duplicar PDFs", async () => {
    mocks.uploadPrivate.mockRejectedValueOnce({response:{status:503}});
    mocks.invoke.mockRejectedValueOnce({response:{status:503}});
    const stages = [];
    const buildPdf = async role => ({fileName:`${role}.pdf`,blob:new Blob(["%PDF-mock"],{type:"application/pdf"})});
    const result = await queueRoteiroPublication({
      conversaId:"chat-503",clienteId:"client-1",cicloId:"cycle-1",geracaoId:"generation-1",
      videos:[{num:1,titulo:"Video 503"}],marker:"__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:xyz",
      buildPdf,onStage:stage=>stages.push(stage),
    });
    expect(result.jobId).toBe("job-1");
    expect(mocks.uploadPrivate).toHaveBeenCalledTimes(3);
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(stages.some(stage=>stage.includes("Tentando novamente"))).toBe(true);
  });

  it("retoma somente o PDF que falhou e mantem o primeiro no armazenamento privado",async()=>{
    mocks.uploadPrivate.mockResolvedValueOnce({file_uri:"private://uploaded/client.pdf"})
      .mockRejectedValueOnce({response:{status:403}})
      .mockResolvedValueOnce({file_uri:"private://uploaded/production.pdf"});
    const buildPdf=vi.fn(async role=>({fileName:`${role}.pdf`,blob:new Blob(["%PDF-mock"],{type:"application/pdf"})}));
    const payload={conversaId:"chat-resume",clienteId:"client-1",cicloId:"cycle-1",geracaoId:"generation-1",
      videos:[{num:1}],marker:"__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:abc",buildPdf};
    await expect(queueRoteiroPublication(payload)).rejects.toThrow("armazenar PDF Produção");
    expect(mocks.invoke).not.toHaveBeenCalled();
    await queueRoteiroPublication(payload);
    expect(mocks.uploadPrivate).toHaveBeenCalledTimes(3);
    expect(buildPdf.mock.calls.map(([role])=>role)).toEqual(["cliente","producao","producao"]);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it("nao anuncia publicacao em fila quando armazenamento privado falha",async()=>{
    mocks.uploadPrivate.mockRejectedValueOnce(new Error("Armazenamento indisponível"));
    const buildPdf = async role=>({fileName:`${role}.pdf`,blob:new Blob(["%PDF-mock"],{type:"application/pdf"})});
    await expect(queueRoteiroPublication({
      conversaId:"chat-2",clienteId:"client-1",cicloId:"cycle-1",geracaoId:"generation-1",
      videos:[{num:1}],marker:"__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:abc",buildPdf,
    })).rejects.toThrow("Armazenamento indisponível");
    expect(lastRoteiroPublicationJob("chat-2")).toBe("");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
