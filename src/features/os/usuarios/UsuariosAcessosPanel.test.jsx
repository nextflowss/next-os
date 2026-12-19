import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UsuariosAcessosPanel from "./UsuariosAcessosPanel";

const mocks = vi.hoisted(() => ({
  listProfiles: vi.fn(),
  setDisplayName: vi.fn(),
  createProfile: vi.fn(),
  updateProfile: vi.fn(),
  changeStatus: vi.fn(),
  inviteNativeUser: vi.fn(),
  retryNativeInvite: vi.fn(),
  removeNativeUser: vi.fn(),
  refreshAccess: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  nativeAdmin: true,
  nativeSession: false,
  nativeCapabilities: { invite: true, resend: false, removal: true },
}));

vi.mock("@/services/access/access.service", () => ({
  accessService: {
    listProfiles: mocks.listProfiles,
    setDisplayName: mocks.setDisplayName,
    createProfile: mocks.createProfile,
    updateProfile: mocks.updateProfile,
    changeStatus: mocks.changeStatus,
    inviteNativeUser: mocks.inviteNativeUser,
    retryNativeInvite: mocks.retryNativeInvite,
    removeNativeUser: mocks.removeNativeUser,
  },
}));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({
    nativeAdmin: mocks.nativeAdmin,
    nativeCapabilities: mocks.nativeCapabilities,
    refreshAccess: mocks.refreshAccess,
  }),
}));
vi.mock("@/lib/app-params", () => ({ appParams: { get nativeSession() { return mocks.nativeSession; } } }));
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));

const policy = {
  roleMaxModules: {
    admin: ["hoje", "clientes", "usuarios"],
    producao: ["hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao"],
    comercial: ["clientes", "propostas_ia", "contratos", "catalogo", "central_ia_comercial"],
    financeiro: ["financeiro"],
  },
  categories: ["gravacao", "edicao", "trafego_pago"],
  planCapabilities: ["social", "whatsapp", "whatsapp_agent", "mcp"],
};

function profile(overrides = {}) {
  return {
    id: "access-2",
    user_id: "user-2",
    nome: "Pessoa Alvo",
    email_normalizado: "alvo@next.test",
    papel: "producao",
    status: "ativo",
    modulos_habilitados: [...policy.roleMaxModules.producao],
    effectiveModules: [...policy.roleMaxModules.producao],
    categorias_responsabilidade: [],
    observacoes: "",
    ...overrides,
  };
}

function loaded(profiles = [profile()]) {
  return { profiles, policy };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.nativeAdmin = true;
  mocks.nativeSession = false;
  mocks.nativeCapabilities = { invite: true, resend: true, removal: true };
  mocks.listProfiles.mockResolvedValue(loaded());
  mocks.createProfile.mockResolvedValue({});
  mocks.updateProfile.mockResolvedValue({});
  mocks.changeStatus.mockResolvedValue({});
  mocks.inviteNativeUser.mockResolvedValue({ invited: true, alreadyCompleted: false });
  mocks.retryNativeInvite.mockResolvedValue({ invited: true, retry: true, alreadyCompleted: false });
  mocks.removeNativeUser.mockResolvedValue({});
  mocks.refreshAccess.mockResolvedValue({});
});

afterEach(() => cleanup());

async function renderLoaded(profiles) {
  if (profiles) mocks.listProfiles.mockResolvedValue(loaded(profiles));
  render(<UsuariosAcessosPanel />);
  await screen.findByText("Pessoa Alvo");
}

async function confirmAction(title) {
  fireEvent.click(screen.getByTitle(title));
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar" }));
}

describe("UsuariosAcessosPanel isolado da Base44", () => {
  it("pesquisa por nome ou e-mail", async () => {
    await renderLoaded([
      profile(),
      profile({ id: "access-3", nome: "Outra Pessoa", email_normalizado: "outra@next.test" }),
    ]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar usuários por nome ou e-mail" }), { target: { value: "outra@" } });
    expect(screen.getByText("Outra Pessoa")).toBeTruthy();
    expect(screen.queryByText("Pessoa Alvo")).toBeNull();
  });

  it("cria autorizacao com papel, reducao de modulos e categorias", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /nova autoriza/i }));
    fireEvent.change(screen.getByPlaceholderText("Nome"), { target: { value: "Nova Pessoa" } });
    fireEvent.change(screen.getByPlaceholderText("E-mail"), { target: { value: "nova@next.test" } });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "comercial" } });
    fireEvent.click(screen.getByText("Propostas"));
    fireEvent.click(screen.getByText("Gravação"));
    fireEvent.click(screen.getByRole("button", { name: /salvar/i }));

    await waitFor(() => expect(mocks.createProfile).toHaveBeenCalledTimes(1));
    expect(mocks.createProfile.mock.calls[0][0]).toMatchObject({
      nome: "Nova Pessoa",
      email: "nova@next.test",
      papel: "comercial",
      modulos_habilitados: ["clientes", "contratos", "catalogo", "central_ia_comercial"],
      categorias_responsabilidade: ["gravacao"],
    });
  });

  it("permite cadastrar numero autorizado e habilitar agente do WhatsApp", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /nova autoriza/i }));
    fireEvent.change(screen.getByPlaceholderText("Nome"), { target: { value: "WhatsApp User" } });
    fireEvent.change(screen.getByPlaceholderText("E-mail"), { target: { value: "whatsapp@next.test" } });
    fireEvent.change(screen.getByPlaceholderText("WhatsApp autorizado"), { target: { value: "(98) 98888-7777" } });
    fireEvent.click(screen.getByText("Autorizar agente no WhatsApp"));
    fireEvent.click(screen.getByRole("button", { name: /salvar/i }));
    await waitFor(() => expect(mocks.createProfile).toHaveBeenCalledTimes(1));
    expect(mocks.createProfile.mock.calls[0][0]).toMatchObject({
      whatsapp_numero_autorizado: "(98) 98888-7777",
      whatsapp_agente_habilitado: true,
    });
  });

  it("impede criar e-mail ja cadastrado, incluindo caixa e espacos diferentes", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /nova autoriza/i }));
    fireEvent.change(screen.getByPlaceholderText("Nome"), { target: { value: "Duplicado" } });
    fireEvent.change(screen.getByPlaceholderText("E-mail"), { target: { value: " ALVO@NEXT.TEST " } });
    fireEvent.click(screen.getByRole("button", { name: /salvar/i }));
    expect(mocks.createProfile).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith("Este e-mail já possui uma autorização. Edite o usuário existente.");
    expect(screen.getByRole("searchbox", { name: "Buscar usuários por nome ou e-mail" }).value).toBe("alvo@next.test");
  });

  it("perfil revogado deve ser reativado, nao duplicado", async () => {
    await renderLoaded([profile({ status: "revogado" })]);
    fireEvent.click(screen.getByRole("button", { name: /nova autoriza/i }));
    fireEvent.change(screen.getByPlaceholderText("Nome"), { target: { value: "Duplicado" } });
    fireEvent.change(screen.getByPlaceholderText("E-mail"), { target: { value: "ALVO@NEXT.TEST" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar/i }));
    expect(mocks.createProfile).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith("Este e-mail já tem um perfil revogado. Reative o perfil existente em vez de criar outro.");
    expect(screen.getByTitle("Reativar")).toBeTruthy();
  });

  it("nao exibe registros historicos arquivados mesmo se incluidos na resposta", async () => {
    await renderLoaded([
      profile(),
      profile({ id: "archived-2", nome: "Cadastro legado", status: "revogado", arquivado: true }),
    ]);
    expect(screen.getAllByText("Pessoa Alvo")).toHaveLength(1);
    expect(screen.queryByText("Cadastro legado")).toBeNull();
    expect(screen.getByText("1 perfil(is)")).toBeTruthy();
    expect(screen.getByText("1 ativo(s)")).toBeTruthy();
  });

  it("envia convite pelo backend e só confirma sucesso real", async () => {
    await renderLoaded([profile({ status: "convidado", user_id: "", convite_nativo_enviado_em: "" })]);
    fireEvent.click(screen.getByRole("button", { name: "Convidar" }));
    await waitFor(() => expect(mocks.inviteNativeUser).toHaveBeenCalledWith("access-2"));
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Solicitação de convite aceita pela Base44. A entrega do e-mail depende do provedor.");
  });

  it("mostra convite enviado e permite reenviar quando ainda não há conta nativa", async () => {
    await renderLoaded([profile({ status: "convidado", user_id: "", nativeAccount: null, convite_nativo_enviado_em: "2026-08-08T05:26:48.081Z" })]);
    expect(screen.getByText("Convite enviado")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Convidar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reenviar convite" }));
    await waitFor(() => expect(mocks.retryNativeInvite).toHaveBeenCalledWith("access-2"));
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Reenvio do convite solicitado à Base44. A entrega do e-mail depende do provedor.");
  });

  it("diferencia conta Base44 já existente de convite enviado", async () => {
    mocks.inviteNativeUser.mockResolvedValueOnce({ invited: false, alreadyCompleted: true, nativeAccountExists: true });
    await renderLoaded([profile({ status: "convidado", user_id: "", convite_nativo_enviado_em: "" })]);
    fireEvent.click(screen.getByRole("button", { name: "Convidar" }));
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith("A conta Base44 já existe. O acesso do Next OS foi vinculado ao usuário."));
  });

  it("nunca oferece convite quando a conta nativa já está vinculada", async () => {
    await renderLoaded([profile({
      status: "convidado",
      user_id: "native-2",
      convite_nativo_enviado_em: "",
      nativeAccount: { id: "native-2", role: "user", email: "alvo@next.test" },
    })]);
    expect(screen.getByText("Conta vinculada")).toBeTruthy();
    // A conta nativa existir nao converte automaticamente o status de permissao em ativo.
    expect(screen.getByText("convidado")).toBeTruthy();
    expect(screen.queryByText("ativo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Convidar" })).toBeNull();
  });

  it("permite ativar perfil convidado cuja conta Base44 ja existe", async () => {
    mocks.changeStatus.mockResolvedValueOnce({ profile: { status: "ativo" } });
    await renderLoaded([profile({
      status: "convidado", nativeAccount: { id: "native-2", email: "alvo@next.test", role: "user" },
    })]);
    fireEvent.click(screen.getByRole("button", { name: "Ativar acesso" }));
    await waitFor(() => expect(mocks.changeStatus).toHaveBeenCalledWith("reactivate", "access-2"));
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Acesso ativado.");
  });

  it("não renderiza sugestões de cadastro hardcoded", async () => {
    await renderLoaded();
    expect(screen.queryByText(/Sugestões de cadastro/i)).toBeNull();
    expect(screen.queryByText("Julio Eduardo")).toBeNull();
    expect(screen.queryByText("João")).toBeNull();
    expect(screen.queryByText("Barros Neto")).toBeNull();
    expect(screen.queryByText("Jacob CEO")).toBeNull();
  });

  it("altera papel, reduz modulos e atualiza categorias", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByTitle("Editar"));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "comercial" } });
    fireEvent.click(screen.getByText("Propostas"));
    fireEvent.click(screen.getByText("Edição"));
    fireEvent.click(screen.getByRole("button", { name: /salvar/i }));

    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledTimes(1));
    expect(mocks.updateProfile.mock.calls[0]).toEqual([
      "access-2",
      expect.objectContaining({
        papel: "comercial",
        modulos_habilitados: ["clientes", "contratos", "catalogo", "central_ia_comercial"],
        categorias_responsabilidade: ["edicao"],
      }),
    ]);
  });

  it("exige confirmacao antes de suspender", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByTitle("Suspender"));
    expect(mocks.changeStatus).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Suspender acesso")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(mocks.changeStatus).toHaveBeenCalledWith("suspend", "access-2"));
  });

  it("exige confirmacao antes de revogar", async () => {
    await renderLoaded();
    await confirmAction("Revogar");
    await waitFor(() => expect(mocks.changeStatus).toHaveBeenCalledWith("revoke", "access-2"));
  });

  it("reativa perfil suspenso com conta nativa", async () => {
    mocks.changeStatus.mockResolvedValueOnce({ profile: { status: "ativo" } });
    await renderLoaded([profile({ status: "suspenso", nativeAccount: { id: "user-2", role: "user" } })]);
    fireEvent.click(screen.getByTitle("Reativar"));
    await waitFor(() => expect(mocks.changeStatus).toHaveBeenCalledWith("reactivate", "access-2"));
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Acesso reativado.");
  });

  it("informa convite pendente quando reativação não encontra conta nativa", async () => {
    mocks.changeStatus.mockResolvedValueOnce({ profile: { status: "convidado" } });
    await renderLoaded([profile({ status: "revogado", user_id: "", nativeAccount: null })]);
    fireEvent.click(screen.getByTitle("Reativar"));
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith("Perfil voltou para convidado porque ainda não há conta Base44 vinculada."));
  });

  it("remocao nativa exige perfil revogado e frase reforcada exata", async () => {
    await renderLoaded([profile({ status: "revogado", nativeAccount: { id: "user-2", role: "user" } })]);
    fireEvent.click(screen.getByTitle("Remover conta nativa"));
    const dialog = await screen.findByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: "Confirmar" });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "REMOVER alvo@next.test" } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.removeNativeUser).toHaveBeenCalledWith("access-2", "REMOVER alvo@next.test"));
  });

  it("mantem ultimo admin protegido quando o backend recusa a operacao", async () => {
    mocks.changeStatus.mockRejectedValueOnce(new Error("O último admin ativo deve permanecer."));
    await renderLoaded([profile({ papel: "admin" })]);
    await confirmAction("Suspender");
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("O último admin ativo deve permanecer."));
    expect(screen.getByText("Pessoa Alvo")).toBeTruthy();
  });

  it("mantem autoexclusao protegida quando o backend recusa a operacao", async () => {
    mocks.changeStatus.mockRejectedValueOnce(new Error("Você não pode revogar o próprio acesso."));
    await renderLoaded([profile({ id: "access-current", user_id: "user-current", papel: "admin" })]);
    await confirmAction("Revogar");
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Você não pode revogar o próprio acesso."));
    expect(screen.getByText("Pessoa Alvo")).toBeTruthy();
  });

  it("exibe loading enquanto carrega e informa erro seguro de listagem", async () => {
    let rejectLoad;
    mocks.listProfiles.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectLoad = reject; }));
    render(<UsuariosAcessosPanel />);
    expect(screen.getByText("Carregando acessos...")).toBeTruthy();
    rejectLoad(new Error("Falha segura de listagem."));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Falha segura de listagem."));
    expect(screen.queryByText("Carregando acessos...")).toBeNull();
  });

  it("exibe categorias cadastradas dos perfis nativos sem ativar contas nem oferecer mutações", async () => {
    mocks.nativeSession = true;
    await renderLoaded([
      profile({ responsibilityCategories: ["gravacao", "edicao", "unknown", "edicao"] }),
      profile({ id: "p-1", nome: "Pendente 1", email_normalizado: "pendente1@next.test", status: "pendente_ativacao", effectiveModules: [], responsibilityCategories: ["trafego_pago"] }),
      profile({ id: "p-2", nome: "Pendente 2", email_normalizado: "pendente2@next.test", status: "pendente_ativacao", effectiveModules: [], responsibilityCategories: null }),
    ]);
    expect(screen.getByText("Responsabilidades cadastradas: Gravação, Edição.")).toBeTruthy();
    expect(screen.getByText("Responsabilidades cadastradas: Tráfego Pago. Sem acesso ativo nesta empresa.")).toBeTruthy();
    expect(screen.getByText("Responsabilidades cadastradas: não confirmadas. Sem acesso ativo nesta empresa.")).toBeTruthy();
    expect(screen.getByText("2 aguardando ativação")).toBeTruthy();
    expect(screen.queryByText("unknown")).toBeNull();
    expect(screen.queryByRole("button", { name: /nova autoriza|convidar|reativar/i })).toBeNull();
    expect(screen.queryByTitle("Editar")).toBeNull();
    expect(mocks.changeStatus).not.toHaveBeenCalled();
    expect(mocks.inviteNativeUser).not.toHaveBeenCalled();
  });

  it("distingue o limite da oferta do limite cadastrado sem habilitar convites", async () => {
    mocks.nativeSession = true;
    mocks.listProfiles.mockResolvedValueOnce({ ...loaded(), staffCapacity: { commercialLimit: 10, configuredLimit: 5 } });
    await renderLoaded();
    const limits = screen.getByLabelText("Limites de usuários internos");
    expect(limits.textContent).toContain("Limite da oferta atual: 10 usuários internos.");
    expect(limits.textContent).toContain("Limite cadastrado nesta empresa: 5 usuários internos.");
    expect(limits.textContent).toContain("Clientes do portal não são usuários internos.");
    expect(screen.queryByRole("button", { name: /nova autoriza|convidar|reativar/i })).toBeNull();
    expect(mocks.inviteNativeUser).not.toHaveBeenCalled();
  });

  it("não presume limite cadastrado ou altera o painel do Base44", async () => {
    mocks.nativeSession = true;
    mocks.listProfiles.mockResolvedValueOnce({ ...loaded(), staffCapacity: { commercialLimit: 3, configuredLimit: null } });
    await renderLoaded();
    expect(screen.getByLabelText("Limites de usuários internos").textContent).toContain("Limite cadastrado nesta empresa: não confirmado.");
    cleanup();
    mocks.nativeSession = false;
    mocks.listProfiles.mockResolvedValueOnce({ ...loaded(), staffCapacity: { commercialLimit: 3, configuredLimit: 2 } });
    await renderLoaded();
    expect(screen.queryByLabelText("Limites de usuários internos")).toBeNull();
  });

  it("edita unicamente o nome disponibilizado, exige confirmação e relê o perfil", async () => {
    mocks.nativeSession = true;
    await renderLoaded([profile({ displayNameRevision: 2 })]);
    fireEvent.click(screen.getByRole("button", { name: "Editar nome de exibição" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Nome de exibição" }), { target: { value: "Nome atualizado" } });
    const next = profile({ nome: "Nome atualizado", displayNameRevision: 3 });
    mocks.listProfiles.mockResolvedValueOnce(loaded([next]));
    mocks.setDisplayName.mockResolvedValueOnce({ profileId: "access-2", displayNameRevision: 3 });
    fireEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    expect(await screen.findByText("Nome atualizado")).toBeTruthy();
    expect(mocks.setDisplayName).toHaveBeenCalledExactlyOnceWith("access-2", "Nome atualizado", 2);
    expect(mocks.updateProfile).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Nome de exibição atualizado.");
  });

  it("relê sem sobrescrever após revisão concorrente recusar o nome", async () => {
    mocks.nativeSession = true;
    await renderLoaded([profile({ displayNameRevision: 2 })]);
    fireEvent.click(screen.getByRole("button", { name: "Editar nome de exibição" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Nome de exibição" }), { target: { value: "Outro nome" } });
    mocks.listProfiles.mockResolvedValueOnce(loaded([profile({ nome: "Nome de outra sessão", displayNameRevision: 3 })]));
    mocks.setDisplayName.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    expect(await screen.findByText("Nome de outra sessão")).toBeTruthy();
    expect(mocks.toastError).toHaveBeenCalledWith("O perfil mudou. Abra novamente a edição.");
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Nome de exibição" })).toBeNull();
  });

  it("mantem controles essenciais no viewport mobile basico", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    window.dispatchEvent(new Event("resize"));
    await renderLoaded();
    expect(screen.getByRole("heading", { name: "Usuários e acessos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /nova autoriza/i })).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Buscar usuários por nome ou e-mail" })).toBeTruthy();
  });
});
