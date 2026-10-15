import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RoteiroDriveStatus } from "./RoteiroDriveStatus";

const generation = {
  drive_cliente_pdf_file_id: "c-1",
  drive_cliente_pdf_url: "https://drive.google.com/file/d/c-1/view",
  drive_cliente_pdf_content_hash: "hash-da-versao-cliente",
  drive_cliente_pdf_saved_at: "2026-10-15T15:32:00Z",
  drive_producao_pdf_file_id: "p-1",
  drive_producao_pdf_url: "https://drive.google.com/file/d/p-1/view",
  drive_producao_pdf_content_hash: "hash-da-versao-anterior",
  drive_producao_pdf_saved_at: "2026-10-15T15:34:00Z",
};

describe("RoteiroDriveStatus", () => {
  it("mostra cada PDF separadamente e não chama uma versão antiga de atual", () => {
    render(<RoteiroDriveStatus generation={generation} expectedHashes={{
      cliente: "hash-da-versao-cliente",
      producao: "hash-da-nova-versao",
    }} />);
    expect(screen.getByText("PDF Cliente")).toBeTruthy();
    expect(screen.getByText("PDF Produção")).toBeTruthy();
    expect(screen.getAllByText(/Salvo no Drive/)).toHaveLength(1);
    expect(screen.getByText("Versão anterior no Drive")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Abrir PDF Cliente no Drive" }).getAttribute("href"))
      .toBe(generation.drive_cliente_pdf_url);
  });
  it("mostra envio em andamento e erro sem alegar salvamento", () => {
    render(<RoteiroDriveStatus generation={generation} expectedHashes={{}} status={{
      cliente: {phase:"uploading"},
      producao: {phase:"error"},
    }} />);
    expect(screen.getByText("Enviando ao Drive...")).toBeTruthy();
    expect(screen.getByText("Falha no envio")).toBeTruthy();
    expect(screen.queryByText("Salvo no Drive")).toBeNull();
  });
  it("exibe confirmação com link atualizado após resposta real do Drive", () => {
    render(<RoteiroDriveStatus generation={generation} expectedHashes={{}} status={{
      cliente: {phase:"saved",url:"https://drive.google.com/file/d/c-2/view",savedAt:"2026-10-15T16:22:00Z"},
    }} />);
    expect(screen.getAllByText(/Salvo no Drive/)).toHaveLength(1);
    expect(screen.getByRole("link", {name:"Abrir PDF Cliente no Drive"}).getAttribute("href"))
      .toBe("https://drive.google.com/file/d/c-2/view");
  });
});
