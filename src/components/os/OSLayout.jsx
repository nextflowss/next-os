import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import {
  BarChart3,
  Calculator,
  BookMarked,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  ChevronDown,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Film,
  FileText,
  FileSignature,
  HandCoins,
  LogOut,
  Menu,
  RefreshCw,
  ReceiptText,
  Settings,
  Sparkles,
  Sun,
  Users,
  WalletCards,
  Package,
} from "lucide-react";
import { authorizedDataService } from "@/services/access/access.service";
import NextLogo from "../NextLogo";
import ThemeToggle from "../ThemeToggle";
import NotificationBell from "./NotificationBell";
import UploadStatusPanel from "./UploadStatusPanel";
import { installNextOSWheelScrollFallback } from "@/lib/nextos-wheel-scroll";

export const PRIMARY_FLOW_NAV_ITEMS = [
  { icon: Users, label: "Clientes", to: "/os/clientes", module: "clientes" },
  { icon: FileSignature, label: "Propostas", to: "/os/propostas", module: "propostas_ia" },
  { icon: FileText, label: "Contratos", to: "/os/contratos", module: "contratos" },
  { icon: WalletCards, label: "Caixa", to: "/os/financeiro/caixa", module: "financeiro_caixa" },
  { icon: RefreshCw, label: "Produção", to: "/os/ciclos", module: "ciclos" },
  { icon: CheckSquare, label: "Tarefas", to: "/os/tarefas", module: "tarefas" },
  { icon: Film, label: "Entregas", to: "/os/pecas", module: "pecas" },
];

export const PRODUCTION_NAV_ITEMS = PRIMARY_FLOW_NAV_ITEMS.filter((item) => ["ciclos", "tarefas", "pecas"].includes(item.module));

const OS_PAGE_TITLES = [
  ["/os/financeiro/simulador", "Simulador de Divisão"],
  ["/os/financeiro/relatorios", "Relatórios Financeiros"],
  ["/os/financeiro/receber", "Cobranças"],
  ["/os/financeiro/pagar", "Contas a Pagar"],
  ["/os/financeiro/caixa", "Caixa"],
  ["/os/saas", "Dashboard SaaS"],
  ["/os/central-ia", "Nex"],
  ["/os/config/usuarios", "Usuários e Acessos"],
  ["/os/config/empresas", "Empresas"],
  ["/os/config/assinatura", "Minha assinatura"],
  ["/os/config", "Configurações"],
  ["/os/clientes", "Clientes"],
  ["/os/propostas", "Propostas"],
  ["/os/contratos", "Contratos"],
  ["/os/projetos", "Projetos"],
  ["/os/ciclos", "Ciclos de produção"],
  ["/os/tarefas", "Tarefas"],
  ["/os/pecas", "Entregáveis"],
  ["/os/mensuracao", "Mensuração"],
  ["/os/roteiros", "Roteiros IA"],
  ["/os/catalogo/produtos", "Produtos"],
  ["/os/catalogo/servicos", "Serviços"],
  ["/os/catalogo", "Catálogos"],
  ["/os/trabalhos", "Portfólio"],
  ["/os/docs", "Manual do Next OS"],
  ["/os/hoje", "Hoje"],
  ["/os", "Visão Geral"],
];

function pageTitleForPath(pathname) {
  return OS_PAGE_TITLES.find(([path]) => path === "/os" ? pathname === path : pathname.startsWith(path))?.[1] || "Next OS";
}

const quickNavItems = [
  { icon: BarChart3, label: "SaaS", to: "/os/saas", platformAdmin: true },
  { icon: Sun, label: "Hoje", to: "/os/hoje", module: "hoje" },
  { icon: CheckSquare, label: "Tarefas", to: "/os/tarefas", module: "tarefas" },
  { icon: Film, label: "Entregáveis", to: "/os/pecas", module: "pecas" },
  { icon: Users, label: "Clientes", to: "/os/clientes", module: "clientes" },
  { icon: Bot, label: "Nex", to: "/os/central-ia", anyModule: ["central_ia_producao", "central_ia_comercial"] },
];

// O menu expõe o trabalho diário e empacota o restante por finalidade.
// Rotas e permissões permanecem independentes da organização visual.
const navGroups = [
  { label: "Comercial", icon: FileSignature, items: [
    { icon: FileSignature, label: "Propostas", to: "/os/propostas", module: "propostas_ia" },
    { icon: FileText, label: "Contratos", to: "/os/contratos", module: "contratos" },
  ] },
  { label: "Produção", icon: Film, items: [
    { icon: RefreshCw, label: "Ciclos", to: "/os/ciclos", module: "ciclos" },
    { icon: Briefcase, label: "Projetos", to: "/os/projetos", module: "projetos" },
    { icon: Sparkles, label: "Roteiros IA", to: "/os/roteiros", module: "roteiros_ia" },
    { icon: BarChart3, label: "Mensuração", to: "/os/mensuracao", module: "pecas" },
  ] },
  { label: "Financeiro", icon: WalletCards, items: [
    { icon: WalletCards, label: "Caixa", to: "/os/financeiro/caixa", module: "financeiro_caixa" },
    { icon: HandCoins, label: "Cobranças", to: "/os/financeiro/receber", module: "financeiro" },
    { icon: ReceiptText, label: "Despesas", to: "/os/financeiro/pagar", module: "financeiro" },
    { icon: BarChart3, label: "Relatório financeiro", to: "/os/financeiro/relatorios", module: "financeiro" },
    { icon: Calculator, label: "Simulador", to: "/os/financeiro/simulador", module: "financeiro" },
  ] },
  { label: "Catálogos", icon: BookOpen, items: [
    { icon: BookOpen, label: "Serviços", to: "/os/catalogo/servicos", module: "catalogo" },
    { icon: Package, label: "Produtos", to: "/os/catalogo/produtos", module: "catalogo" },
  ] },
  { label: "Sistema", icon: Settings, items: [
    { icon: Users, label: "Usuários", to: "/os/config/usuarios", module: "usuarios" },
    { icon: BookMarked, label: "Manual", to: "/os/docs", module: "documentacao" },
    { icon: Settings, label: "Configurações", to: "/os/config", module: "configuracoes" },
    { icon: Briefcase, label: "Portfólio", to: "/os/trabalhos", module: "trabalhos", platformAdmin: true },
  ] },
];

export default function OSLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [companyBranding, setCompanyBranding] = useState({});
  const [companyLogoFailed, setCompanyLogoFailed] = useState(false);
  // Apenas um grupo fica aberto, e todos iniciam recolhidos.
  const [openGroup, setOpenGroup] = useState(null);
  const { pathname } = useLocation();
  const { user, papel = user?.role, canAccessModule = () => true, logout = () => {}, refreshAccess = async () => null, billingRecoveryOnly = false, isPlatformAdmin = false, empresaIsPlataforma = false, empresaId = "", empresaNome = "", workspaces = [], switchWorkspace = async () => null, switchingWorkspace = false } = useAuth();
  useEffect(() => {
    document.title = `${pageTitleForPath(pathname)} | Next`;
  }, [pathname]);

  useEffect(() => {
    let active = true;
    setCompanyLogoFailed(false);
    if (!empresaId) {
      setCompanyBranding({});
      return () => { active = false; };
    }
    void authorizedDataService.getCompanyBranding()
      .then((branding) => { if (active) setCompanyBranding(branding || {}); })
      .catch(() => { if (active) setCompanyBranding({}); });
    return () => { active = false; };
  }, [empresaId]);

  const companyLogoUrl = String(companyBranding?.logo_url || "").trim();
  const companyDisplayName = String(companyBranding?.nome_fantasia || companyBranding?.razao_social || empresaNome || "Empresa").trim();
  const companyBrand = companyLogoUrl && !companyLogoFailed
    ? <img src={companyLogoUrl} alt={`Logo ${companyDisplayName}`} onError={() => setCompanyLogoFailed(true)} className="h-8 max-w-[9rem] object-contain object-left" />
    : empresaIsPlataforma
      ? <NextLogo size="sm" />
      : <span className="max-w-[9rem] truncate text-sm font-black text-foreground" title={companyDisplayName}>{companyDisplayName}</span>;

  useEffect(() => {
    const root = document.querySelector(".os-app-shell");
    const mainScroller = root?.querySelector(".os-main-content");
    return installNextOSWheelScrollFallback(root, mainScroller);
  }, []);

  useEffect(() => {
    const mainScroller = document.querySelector(".os-main-content");
    if (!mainScroller || !document.body) return undefined;

    const syncModalScrollLock = () => {
      const hasOpenModal = Boolean(document.querySelector(".os-modal-overlay"));
      mainScroller.classList.toggle("os-main-content--modal-locked", hasOpenModal);
      document.documentElement.classList.toggle("os-modal-open", hasOpenModal);
    };

    const observer = new MutationObserver(syncModalScrollLock);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "data-state"],
    });
    syncModalScrollLock();

    return () => {
      observer.disconnect();
      mainScroller.classList.remove("os-main-content--modal-locked");
      document.documentElement.classList.remove("os-modal-open");
    };
  }, []);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshAccess();
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshAccess();
    }, 5 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.clearInterval(intervalId);
    };
  }, [refreshAccess]);
  const visibleQuickItems = quickNavItems.filter((item) => {
    if (item.platformAdmin) return isPlatformAdmin;
    return item.module
      ? canAccessModule(item.module)
      : item.anyModule?.some((module) => canAccessModule(module));
  });
  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.platformAdmin && !isPlatformAdmin) return false;
        return item.module
          ? canAccessModule(item.module)
          : item.anyModule?.some((module) => canAccessModule(module));
      }),
    }))
    .filter((group) => group.items.length > 0);

  const activeNavTarget = [...visibleQuickItems, ...visibleGroups.flatMap((group) => group.items || [])]
    .map((item) => item.to)
    .filter((to) => to === "/os" ? pathname === "/os" : pathname === to || pathname.startsWith(`${to}/`))
    .sort((left, right) => right.length - left.length)[0] || "";

  const isNavItemActive = (to) => activeNavTarget === to;

  const isGroupActive = (group) =>
    group.items?.some((item) => isNavItemActive(item.to));

  const toggleGroup = (label) =>
    setOpenGroup((previous) => previous === label ? null : label);

  const isExpanded = (group) => openGroup === group.label;

  // Renderiza o conteúdo diretamente para preservar o mesmo <nav> entre mudanças
  // de rota. Um componente declarado dentro de OSLayout ganha uma nova identidade
  // a cada render e fazia o navegador recriar o menu, zerando o scroll lateral.
  const renderSidebarContent = ({ navigationLabel, isCollapsed, mobileNotifications = false }) => (
    <div className="flex h-full flex-col">
      <div className="border-b border-border p-4">
        <div className="flex items-center justify-between">
          {!isCollapsed ? companyBrand : null}
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          aria-label={isCollapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
          className="hidden rounded p-1 text-foreground/50 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 xl:flex"
        >
          {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        </div>
        {!isCollapsed && workspaces.length > 1 ? (
          <label className="mt-3 block">
            <span className="mb-1 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground"><Building2 className="h-3 w-3" /> Workspace</span>
            <select aria-label="Trocar workspace" value={empresaId} disabled={switchingWorkspace} onChange={(event) => void switchWorkspace(event.target.value)} className="h-9 w-full rounded-lg border border-border bg-background px-2 text-xs font-semibold text-foreground outline-none focus:border-next-pink/50 disabled:opacity-50">
              {workspaces.map((workspace) => <option key={workspace.empresaId} value={workspace.empresaId}>{workspace.nome}</option>)}
            </select>
          </label>
        ) : null}
      </div>

      <nav aria-label={navigationLabel} className="os-sidebar-nav flex-1 space-y-1 overflow-y-auto p-2">
        {visibleQuickItems.length > 0 ? (
          <div className="mb-2 space-y-0.5 border-b border-border/70 pb-2">
            {visibleQuickItems.map(({ icon: Icon, label, to }) => {
              const active = isNavItemActive(to);
              return (
                <Link key={to} to={to}
                  onClick={() => { setMobileOpen(false); if (mobileNotifications) setOpenGroup(null); }}
                  aria-current={active ? "page" : undefined}
                  title={isCollapsed ? label : undefined}
                  className={`flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 ${isCollapsed ? "justify-center" : ""} ${active ? "border border-next-pink/20 bg-next-pink/15 font-semibold text-next-pink" : "text-foreground/70 hover:bg-foreground/5 hover:text-foreground"}`}>
                  <Icon className="h-4 w-4 shrink-0" />
                  {!isCollapsed && <span className="truncate">{label}</span>}
                </Link>
              );
            })}
          </div>
        ) : null}
        {visibleGroups.map((group) => {
          const GroupIcon = group.icon;
          const groupActive = isGroupActive(group);
          const expanded = !isCollapsed && isExpanded(group);
          return (
            <div key={group.label}>
              <button type="button"
                onClick={() => {
                  if (isCollapsed) { setCollapsed(false); setOpenGroup(group.label); }
                  else toggleGroup(group.label);
                }}
                title={isCollapsed ? group.label : undefined}
                aria-label={isCollapsed ? group.label : undefined}
                aria-expanded={expanded}
                className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 ${isCollapsed ? "justify-center" : ""} ${groupActive ? "bg-next-pink/[0.08] text-next-pink" : "text-foreground/60 hover:bg-foreground/5 hover:text-foreground"}`}>
                <span className="flex min-w-0 items-center gap-3">
                  <GroupIcon className="h-4 w-4 shrink-0" />
                  {!isCollapsed && <span className="truncate">{group.label}</span>}
                </span>
                {!isCollapsed && <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />}
              </button>
              {expanded ? (
                <div className="mt-0.5 space-y-0.5 pb-1">
                  {group.items.map(({ icon: Icon, label, to }) => {
                    const active = isNavItemActive(to);
                    return (
                      <Link key={to} to={to}
                        onClick={() => { setMobileOpen(false); if (mobileNotifications) setOpenGroup(null); }}
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-10 min-w-0 items-center gap-3 rounded-xl py-2 pl-8 pr-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 ${active ? "border border-next-pink/20 bg-next-pink/15 font-semibold text-next-pink" : "text-foreground/65 hover:bg-foreground/5 hover:text-foreground"}`}>
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 truncate">{label}</span>
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </nav>

      <div className="border-t border-border p-4">
        <div className="mb-5 flex items-center justify-between gap-2">
          <ThemeToggle />
          {!isCollapsed && !billingRecoveryOnly ? <NotificationBell mobile={mobileNotifications} /> : null}
        </div>
        {user && !isCollapsed ? (
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-next-pink/20 text-xs font-bold text-next-pink">
              {user.full_name?.charAt(0) || "?"}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-foreground">{user.full_name}</p>
              <p className="text-[10px] capitalize text-foreground/40">{papel}</p>
            </div>
          </div>
        ) : null}
        <button
          onClick={() => logout(true)}
          className={`flex items-center gap-2 text-xs text-foreground/45 transition-colors hover:text-foreground ${isCollapsed ? "justify-center" : ""}`}
        >
          <LogOut className="h-4 w-4" />
          {!isCollapsed ? "Sair" : null}
        </button>
      </div>
    </div>
  );

  const isAIWorkspace = ["/os/roteiros", "/os/central-ia", "/os/propostas"].some((path) => pathname.startsWith(path));

  return (
    <div className="os-app-shell flex h-[100dvh] min-h-0 overflow-hidden bg-background text-foreground">
      <aside className={`os-desktop-sidebar hidden flex-shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-all duration-300 xl:flex ${collapsed ? "w-16" : "w-56"}`}>
        {renderSidebarContent({ navigationLabel: "Navegação principal", isCollapsed: collapsed })}
      </aside>

      {mobileOpen ? (
        <div className="os-mobile-drawer fixed inset-0 z-50 flex xl:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex w-56 max-w-[calc(100vw-2rem)] flex-col border-r border-sidebar-border bg-sidebar">
            {renderSidebarContent({ navigationLabel: "Navegação mobile", isCollapsed: false, mobileNotifications: true })}
          </aside>
        </div>
      ) : null}

      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="os-mobile-topbar flex items-center gap-3 border-b border-border bg-card/95 px-4 py-3 backdrop-blur-xl xl:hidden">
          <button type="button" onClick={() => setMobileOpen(true)} aria-label="Abrir menu" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-secondary/60 text-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60">
            <Menu className="h-5 w-5" />
          </button>
          {companyBrand}
          <div className="flex-1" />
          {!billingRecoveryOnly ? <NotificationBell mobile /> : null}
          <ThemeToggle />
          <span className="text-xs text-foreground/40 hidden sm:inline">{user?.full_name}</span>
        </div>

        <main className={`os-main-content flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6 ${isAIWorkspace ? "os-main-content--chat" : ""}`}>
          <Outlet />
        </main>
        {!billingRecoveryOnly ? <UploadStatusPanel /> : null}
      </div>
    </div>
  );
}
