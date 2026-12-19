import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoogleWorkspacePanel } from "./GoogleWorkspacePanel";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  listOptions: vi.fn(),
  isAdmin: true,
  isPlatformAdmin: true,
  disconnect: vi.fn(),
  listPublicDriveContexts:vi.fn(),
  syncPublicDriveContext:vi.fn(),
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ isAdmin: mocks.isAdmin, isPlatformAdmin: mocks.isPlatformAdmin }),
}));
vi.mock("@/services/google/google-workspace.service", () => ({
  googleWorkspaceService: {
    status: mocks.status,
    listOptions: mocks.listOptions,
    startConnection: vi.fn(),
    disconnect: mocks.disconnect,
    updateSettings: vi.fn(),
    listPublicDriveContexts:mocks.listPublicDriveContexts,
    syncPublicDriveContext:mocks.syncPublicDriveContext,
  },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning:vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isAdmin = true;
  mocks.isPlatformAdmin = true;
  mocks.listOptions.mockResolvedValue({ calendars: [] });
});
afterEach(() => cleanup());

describe("configuração Google multiempresa", () => {
  it("na plataforma exibe conta expirada, URL exata e configuração Google Cloud", async () => {
    mocks.status.mockResolvedValue({
      googleAppConfigured: true,
      oauthRedirectUri: "https://nextflowss.com/oauth/google/callback",
      oauthClientId: "public-test-client.apps.googleusercontent.com",
      connection: { status: "expired", email: "conta-next@example.test" },
    });
    render(<GoogleWorkspacePanel />);
    expect(await screen.findByText("Reconexão necessária")).toBeTruthy();
    expect(screen.getByText("conta-next@example.test")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Conectar Google" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Sair do Google|Trocar conta Google|Atualizar/i })).toBeNull();
    expect(screen.getByLabelText("URI de retorno Google OAuth").value)
      .toBe("https://nextflowss.com/oauth/google/callback");
    expect(screen.getByText(/Cliente OAuth Web:/)).toBeTruthy();
  });

  it("admin da empresa assinante vê sua própria conta, sem configurações técnicas da plataforma", async () => {
    mocks.isPlatformAdmin = false;
    mocks.status.mockResolvedValue({
      googleAppConfigured: true,
      oauthRedirectUri: "https://nextflowss.com/oauth/google/callback",
      connection: { status: "active", email: "cliente@example.test", driveEnabled: true },
    });
    render(<GoogleWorkspacePanel />);
    await waitFor(() => expect(screen.getAllByText("cliente@example.test").length).toBeGreaterThan(0));
    expect(screen.getByRole("button", { name: "Sair do Google" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Conectar Google" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Atualizar" })).toBeNull();
    expect(screen.queryByText(/Cliente OAuth Web:/)).toBeNull();
    expect(screen.queryByLabelText("URI de retorno Google OAuth")).toBeNull();
  });

  it("depois de sair, apresenta somente Conectar e preserva os dados anteriores", async () => {
    mocks.status.mockResolvedValueOnce({
      googleAppConfigured: true,
      connection: { status: "active", email: "empresa@example.test", driveEnabled: true },
    }).mockResolvedValue({
      googleAppConfigured: true,
      connection: { status: "revoked", email: "empresa@example.test", driveEnabled: true },
    });
    mocks.disconnect.mockResolvedValue({ ok: true });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      render(<GoogleWorkspacePanel />);
      fireEvent.click(await screen.findByRole("button", { name: "Sair do Google" }));
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining("arquivos antigos não serão apagados"));
      await waitFor(() => expect(mocks.disconnect).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByRole("button", { name: "Conectar Google" })).toBeTruthy());
      expect(screen.queryByRole("button", { name: "Sair do Google" })).toBeNull();
      expect(screen.getByText("Não conectado")).toBeTruthy();
      expect(screen.queryByText("Reconexão necessária")).toBeNull();
      expect(screen.getByText("empresa@example.test")).toBeTruthy();
    } finally {
      confirm.mockRestore();
    }
  });

  it("cancelar a confirmação mantém a conta conectada", async () => {
    mocks.status.mockResolvedValue({
      googleAppConfigured: true,
      connection: { status: "active", email: "empresa@example.test", driveEnabled: true },
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      render(<GoogleWorkspacePanel />);
      fireEvent.click(await screen.findByRole("button", { name: "Sair do Google" }));
      expect(mocks.disconnect).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Sair do Google" })).toBeTruthy();
    } finally {
      confirm.mockRestore();
    }
  });

  it("equipe de produção não precisa nem pode reconectar a conta da empresa", async () => {
    mocks.isAdmin = false;
    mocks.isPlatformAdmin = false;
    mocks.status.mockResolvedValue({
      googleAppConfigured: true,
      connection: { status: "expired", email: "cliente@example.test" },
    });
    render(<GoogleWorkspacePanel />);
    await waitFor(() => expect(screen.getByText("Reconexão necessária")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Conectar Google" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sair do Google" })).toBeNull();
    expect(screen.getByText(/Somente o administrador da empresa/)).toBeTruthy();
  });
});

describe("regularização administrativa das permissões",()=>{
  it("processa inventário do tenant sequencialmente e distingue confirmado, liberado e revisão",async()=>{
    mocks.status.mockResolvedValue({googleAppConfigured:true,connection:{status:"active",driveEnabled:true}});
    mocks.listPublicDriveContexts.mockResolvedValue({empresaId:"tenant-a",contexts:[{kind:"cycle",id:"c1",label:"Ciclo teste"},{kind:"project",id:"p1",label:"Projeto teste"}],withoutStructure:1});
    mocks.syncPublicDriveContext.mockResolvedValueOnce({ok:true,auditRecorded:true,results:[{state:"confirmed",label:"Entregáveis"},{state:"review",label:"Roteiros",reason:"Pasta mista"}]}).mockResolvedValueOnce({ok:true,auditRecorded:true,results:[{state:"released",label:"Takes"}]});
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
    try{
      render(<GoogleWorkspacePanel/>);
      fireEvent.click(await screen.findByRole("button",{name:"Sincronizar permissões do Drive"}));
      await waitFor(()=>expect(screen.getByText("2/2 contextos consultados · 1 com acesso atual · 1 regularizados · 1 revisões · 0 erros")).toBeTruthy());
      expect(mocks.syncPublicDriveContext.mock.calls).toEqual([["tenant-a","cycle","c1",false],["tenant-a","project","p1",false]]);
      expect(screen.getByText("Ciclo teste · Roteiros: Pasta mista")).toBeTruthy();
      expect(screen.getByText("1 contextos sem estrutura cadastrada.")).toBeTruthy();
    }finally{confirm.mockRestore();}
  });
  it("inspeciona compartilhamento sem executar a fase de aplicação",async()=>{
    mocks.status.mockResolvedValue({googleAppConfigured:true,connection:{status:"active",driveEnabled:true}});
    mocks.listPublicDriveContexts.mockResolvedValue({empresaId:"tenant-a",contexts:[{kind:"project",id:"p1",label:"Projeto teste"}]});
    mocks.syncPublicDriveContext.mockResolvedValue({ok:true,preview:true,results:[{state:"would_release",label:"Takes"},{state:"review",label:"Materiais internos",reason:"Acesso amplo detectado"}]});
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
    try{
      render(<GoogleWorkspacePanel/>);
      fireEvent.click(await screen.findByRole("button",{name:"Inspecionar compartilhamento"}));
      await waitFor(()=>expect(screen.getByText(/1 mudanças previstas/)).toBeTruthy());
      expect(confirm).not.toHaveBeenCalled();
      expect(mocks.syncPublicDriveContext.mock.calls).toEqual([["tenant-a","project","p1",true]]);
      expect(screen.getByText("Projeto teste · Materiais internos: Acesso amplo detectado")).toBeTruthy();
    }finally{confirm.mockRestore();}
  });
  it("não inicia alterações quando a confirmação é cancelada",async()=>{
    mocks.status.mockResolvedValue({googleAppConfigured:true,connection:{status:"active"}});
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
    try{
      render(<GoogleWorkspacePanel/>);
      fireEvent.click(await screen.findByRole("button",{name:"Sincronizar permissões do Drive"}));
      expect(mocks.listPublicDriveContexts).not.toHaveBeenCalled();
      expect(mocks.syncPublicDriveContext).not.toHaveBeenCalled();
    }finally{confirm.mockRestore();}
  });
  it("não oferece sincronização para perfil não administrativo",async()=>{
    mocks.isAdmin=false;
    mocks.status.mockResolvedValue({googleAppConfigured:true,connection:{status:"active"}});
    render(<GoogleWorkspacePanel/>);
    await screen.findByText("Conectado");
    expect(screen.queryByRole("button",{name:"Sincronizar permissões do Drive"})).toBeNull();
  });
});
