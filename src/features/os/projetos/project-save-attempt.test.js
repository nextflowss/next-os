import { describe, expect, it } from "vitest";
import { createProjectSaveAttempt } from "./project-save-attempt";

function fixture() {
  let id = 0;
  let scope = "empresa-a:perfil-a";
  return {
    attempt: createProjectSaveAttempt(() => scope, () => "command-" + ++id),
    changeScope: (value) => { scope = value; },
  };
}

describe("confirmação do projeto nativo", () => {
  it("não gera projeto duplicado quando a gravação acontece e a resposta se perde", async () => {
    const { attempt } = fixture();
    const records = new Map();
    const calls = [];
    const options = { data: { nome_projeto: "Vídeo" } };
    const send = async (action, submitted) => {
      calls.push({ action, ...submitted });
      if (!records.has(submitted.commandId)) {
        records.set(submitted.commandId, { id: "projeto-1", ...submitted.data });
        throw new TypeError("Failed to fetch");
      }
      return records.get(submitted.commandId);
    };
    await expect(attempt.submit("create", options, send)).rejects.toThrow("Failed to fetch");
    expect(attempt.needsConfirmation()).toBe(true);
    options.data.nome_projeto = "Valor diferente";
    const result = await attempt.submit("create", options, send);
    expect(result).toEqual({ id: "projeto-1", nome_projeto: "Vídeo" });
    expect(calls[0]).toEqual(calls[1]);
    expect(records.size).toBe(1);
    expect(attempt.needsConfirmation()).toBe(false);
    expect(await attempt.submit("create", options, send)).toBeNull();
  });

  it("bloqueia o segundo clique enquanto a resposta está pendente", async () => {
    const { attempt } = fixture();
    let resolve;
    const first = attempt.submit("update", { id: "P", expectedRevision: "7", data: {} }, () =>
      new Promise((done) => { resolve = done; }));
    expect(attempt.isBusy()).toBe(true);
    expect(await attempt.submit("update", { data: {} }, () => { throw new Error("segunda escrita"); })).toBeNull();
    resolve({ id: "P" });
    expect(await first).toEqual({ id: "P" });
  });

  it("aceita correção após recusa definitiva sem reaproveitar a chave anterior", async () => {
    const { attempt } = fixture();
    const options = { data: { nome_projeto: "Vídeo" } };
    const ids = [];
    await expect(attempt.submit("create", options, async (_action, payload) => {
      ids.push(payload.commandId);
      throw Object.assign(new Error("Dados incompletos"), { status: 422 });
    })).rejects.toThrow("Dados incompletos");
    expect(attempt.needsConfirmation()).toBe(false);
    await attempt.submit("create", options, async (_action, payload) => {
      ids.push(payload.commandId);
      return { id: "P" };
    });
    expect(ids).toEqual(["command-1", "command-2"]);
  });

  it("não reenvia o comando se a empresa ou o perfil mudou", async () => {
    const { attempt, changeScope } = fixture();
    const options = { data: { nome_projeto: "Vídeo" } };
    await expect(attempt.submit("create", options, async () => {
      throw new TypeError("Failed to fetch");
    })).rejects.toThrow();
    changeScope("empresa-b:perfil-a");
    await expect(attempt.submit("create", options, async () => {
      throw new Error("escrita na empresa errada");
    })).rejects.toMatchObject({ code: "PROJECT_SAVE_SCOPE_CHANGED" });
  });
});
