import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClientInstance } from "@/lib/query-client";
const mocks = vi.hoisted(() => ({
  admin: true, allowed: true, load: vi.fn(), warning: vi.fn(), navigate: vi.fn(),
  profile: { id: "p", user_id: "u", empresa_id: "c", status: "ativo" },
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ isAdmin: mocks.admin, canAccessModule: () => mocks.allowed }) }));
vi.mock("@/security/access-session", () => ({ getCurrentAccessProfile: () => mocks.profile }));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("sonner", () => ({ toast: { warning: mocks.warning } }));
vi.mock("@/services/contratos/contract-document.service", () => ({ contractDocumentService: { getCompanySettings: mocks.load } }));
import { ContractLegalNotice, missingCompanyLegalSettings } from "./ContractLegalNotice";

beforeEach(() => {
  queryClientInstance.clear();
  vi.clearAllMocks();
  mocks.admin = true; mocks.allowed = true;
  mocks.load.mockResolvedValue({});
});
afterEach(cleanup);

describe("Aviso juridico contextual", () => {
  it("avisa apenas pendencia confirmada e abre a secao direta de configuracoes", async () => {
    const { container } = render(<ContractLegalNotice />);
    await waitFor(() => expect(mocks.warning).toHaveBeenCalledTimes(1));
    expect(container.textContent).toBe("");
    const options = mocks.warning.mock.calls[0][1];
    options.action.onClick();
    expect(mocks.navigate).toHaveBeenCalledWith("/os/config#company-legal-settings-title");
  });
  it("nao consulta dados juridicos de quem nao tem permissao", async () => {
    mocks.allowed = false;
    render(<ContractLegalNotice />);
    await Promise.resolve();
    expect(mocks.load).not.toHaveBeenCalled();
    expect(mocks.warning).not.toHaveBeenCalled();
  });
  it("erro de leitura nao e confundido com cadastro incompleto", async () => {
    mocks.load.mockRejectedValue(new Error("offline"));
    render(<ContractLegalNotice />);
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(1));
    expect(mocks.warning).not.toHaveBeenCalled();
  });
  it("cadastro completo dispensa o aviso sem remover validacoes de documentos", () => {
    const complete = Object.fromEntries(["razao_social", "cpf_cnpj", "endereco", "numero", "cidade", "uf", "cep", "foro_padrao"].map((field) => [field, "preenchido"]));
    expect(missingCompanyLegalSettings(complete)).toBe(false);
    expect(missingCompanyLegalSettings({ ...complete, foro_padrao: "" })).toBe(true);
    expect(missingCompanyLegalSettings(null)).toBe(false);
  });
});
