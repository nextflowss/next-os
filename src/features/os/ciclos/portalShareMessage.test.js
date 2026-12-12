import { describe, expect, it } from "vitest";
import { buildClientPortalMessage } from "./portalShareMessage";

describe("mensagem do Portal global", () => {
  const url = "https://nextflowss.com/portal?c=cycle-1";

  it("no primeiro acesso envia link e PIN recém-criado", () => {
    const message = buildClientPortalMessage({ nome: "Dagilla Lopes" }, url, "5723");
    expect(message).toContain("Olá, Dagilla!");
    for (const label of ["entregas", "aprovações", "agenda", "cobranças", "contrato", "Acesse:"]) {
      expect(message.toLowerCase()).toContain(label.toLowerCase());
    }
    expect(message).toContain("PIN do primeiro acesso");
    expect(message).toContain("5723");
    expect(message).toContain(url);
    expect(message.split(url)).toHaveLength(2);
  });

  it("no recompartilhamento não revela nem solicita o PIN antigo", () => {
    const message = buildClientPortalMessage({ nome: "Dagilla Lopes" }, url);
    expect(message).toContain("use o seu PIN cadastrado");
    expect(message).not.toContain("PIN do primeiro acesso");
    expect(message).not.toMatch(/\n\d{4}\n/);
    expect(message).toContain(url);
  });

  it("saúda PJ pelo nome completo do representante, nunca pelo nome fantasia", () => {
    const client = { tipo_pessoa: "pj", nome: "Pessoa de Contato", representante_legal_nome: "Maria Helena da Silva", nome_fantasia: "Empresa Exemplo", razao_social: "Empresa Exemplo Ltda" };
    expect(buildClientPortalMessage(client, url)).toContain("Olá, Maria Helena da Silva!");
    expect(buildClientPortalMessage({ ...client, representante_legal_nome: "" }, url)).toContain("Olá, Pessoa de Contato!");
    expect(buildClientPortalMessage({ ...client, representante_legal_nome: "", nome: "Empresa Exemplo" }, url)).toContain("Olá, cliente!");
    expect(buildClientPortalMessage({ tipo_pessoa: "pf", nome: "Ana Souza", nome_fantasia: "Loja Exemplo" }, url)).toContain("Olá, Ana!");
  });

  it("ignora PIN inválido e aceita PIN de quatro dígitos", () => {
    expect(buildClientPortalMessage({}, url, "12345")).not.toContain("12345");
    expect(buildClientPortalMessage({}, url, "0000")).toContain("0000");
  });
});
