import { describe, expect, it } from "vitest";
import { roteiroPdfAlreadySavedAfterRevision, savedRoteiroPdf } from "./roteiroApprovalSync";

const original = {
  gerado_em: "2026-10-15T08:00:00Z",
  ultima_revisao_em: "2026-10-15T12:00:00Z",
  drive_cliente_pdf_file_id: "cliente-original",
  drive_cliente_pdf_url: "https://drive.google.com/file/d/cliente-original/view",
  drive_cliente_pdf_saved_at: "2026-10-15T13:00:00Z",
  drive_producao_pdf_file_id: "producao-original",
  drive_producao_pdf_url: "https://drive.google.com/file/d/producao-original/view",
  drive_producao_pdf_saved_at: "2026-10-15T13:10:00Z",
};

describe("reutilização de PDFs no Drive durante aprovação", () => {
  it("não reenvia versões que já foram salvas após a última revisão", () => {
    expect(roteiroPdfAlreadySavedAfterRevision(original, "cliente")).toBe(true);
    expect(roteiroPdfAlreadySavedAfterRevision(original, "producao")).toBe(true);
    expect(savedRoteiroPdf(original, "cliente").fileId).toBe("cliente-original");
    expect(savedRoteiroPdf(original, "producao").fileId).toBe("producao-original");
  });
  it("só exige substituição do documento cuja revisão é posterior ao salvamento", () => {
    const changed = {
      ...original,
      drive_cliente_pdf_saved_at: "2026-10-15T11:00:00Z",
    };
    expect(roteiroPdfAlreadySavedAfterRevision(changed, "cliente")).toBe(false);
    expect(roteiroPdfAlreadySavedAfterRevision(changed, "producao")).toBe(true);
  });
  it("não usa link sem ID ou sem confirmação de data", () => {
    expect(roteiroPdfAlreadySavedAfterRevision({...original,drive_cliente_pdf_file_id:""}, "cliente")).toBe(false);
    expect(roteiroPdfAlreadySavedAfterRevision({...original,drive_producao_pdf_saved_at:""}, "producao")).toBe(false);
    expect(roteiroPdfAlreadySavedAfterRevision({...original,drive_cliente_pdf_url:"https://example.com/foo"}, "cliente")).toBe(false);
  });
});
