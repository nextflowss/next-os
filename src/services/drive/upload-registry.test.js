import { beforeEach, describe, expect, it } from "vitest";
import {
  beginTrackedUpload, dismissTrackedUpload, failTrackedUpload, finishTrackedUpload,
  getUploadSnapshot, getTrackedUpload, isActiveUpload, makeUploadKey,
  makeUploadScope, progressTrackedUpload,
} from "./upload-registry";

beforeEach(() => {
  for (const job of getUploadSnapshot()) dismissTrackedUpload(job.key);
});

describe("registro global de transferencias do Drive", () => {
  it("acompanha progresso, impede duplicacao e confirma finalizacao", () => {
    const scope = makeUploadScope("operador", "empresa-1");
    const key = makeUploadKey({ scope, clienteId: "cliente", cicloId: "ciclo", pecaId: "peca", target: "deliverables" });
    expect(beginTrackedUpload({ key, scope, label: "Reel 01", fileName: "reel.mp4", pecaId: "peca" })).toBe(true);
    expect(beginTrackedUpload({ key, scope, label: "Reel 01", fileName: "reel.mp4", pecaId: "peca" })).toBe(false);
    progressTrackedUpload(key, { phase: "uploading", percent: 63 });
    expect(getTrackedUpload(key)).toMatchObject({ phase: "uploading", percent: 63 });
    expect(isActiveUpload(getTrackedUpload(key))).toBe(true);
    finishTrackedUpload(key, { webViewLink: "https://drive.google.com/file/d/ok/view" });
    expect(getTrackedUpload(key)).toMatchObject({ phase: "done", percent: 100 });
    expect(isActiveUpload(getTrackedUpload(key))).toBe(false);
    dismissTrackedUpload(key);
    expect(getTrackedUpload(key)).toBeNull();
  });

  it("separa trabalho por usuario e empresa sem persistir bytes ou token", () => {
    const firstScope = makeUploadScope("operador", "empresa-1");
    const secondScope = makeUploadScope("operador", "empresa-2");
    const descriptor = { clienteId: "cliente", projetoId: "projeto", pecaId: "peca", target: "project_deliverables" };
    const firstKey = makeUploadKey({ ...descriptor, scope: firstScope });
    const secondKey = makeUploadKey({ ...descriptor, scope: secondScope });
    expect(firstKey).not.toBe(secondKey);
    beginTrackedUpload({ key: firstKey, scope: firstScope, label: "Arquivo", fileName: "a.mp4", pecaId: "peca" });
    const stored = window.sessionStorage.getItem("nextos-upload-status-v1") || "";
    expect(stored).toContain("a.mp4");
    expect(stored).not.toContain("FileObject");
    expect(stored).not.toContain("Bearer ");
    failTrackedUpload(firstKey, "Sem conexao");
    expect(isActiveUpload(getTrackedUpload(firstKey))).toBe(false);
  });
});
