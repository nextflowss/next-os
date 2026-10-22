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
  ChevronDown,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Film,
  FileText,
  FileSignature,
  HandCoins,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  ReceiptText,
  Settings,
  Sparkles,
  Sun,
  Users,
  WalletCards,
} from "lucide-react";
import NextLogo from "../NextLogo";
import ThemeToggle from "../ThemeToggle";
import NotificationBell from "./NotificationBell";
import UploadStatusPanel from "./UploadStatusPanel";

export const PRIMARY_FLOW_NAV_ITEMS = [
  { icon: Users, label: "CRM", to: "/os/clientes", module: "clientes" },
  { icon: FileSignature, label: "Propostas", to: "/os/propostas", module: "propostas_ia" },
  { icon: FileText, label: "Contratos", to: "/os/contratos", module: "contratos" },
  { icon: WalletCards, label: "Caixa", to: "/os/financeiro/caixa", module: "financeiro_caixa" },
  { icon: RefreshCw, label: "Ciclos", to: "/os/ciclos", module: "ciclos" },
  { icon: CheckSquare, label: "Tarefas", to: "/os/tarefas", module: "tarefas" },
  { icon: Film, label: "Entregáveis", to: "/os/pecas", module: "pecas" },
];

export const PRODUCTION_NAV_ITEMS = PRIMARY_FLOW_NAV_ITEMS.filter((item) => ["ciclos", "tarefas", "pecas"].includes(item.module));

const OS_PAGE_TITLES = [
  ["/os/financeiro/simulador", "Simulador de Divisão"],
  ["/os/financeiro/relatorios", "Relatórios Financeiros"],
  ["/os/financeiro/receber", "Contas a Receber"],
  ["/os/financeiro/pagar", "Contas a Pagar"],
  ["/os/financeiro/caixa", "Caixa"],
  ["/os/central-ia", "Central IA"],
  ["/os/config/usuarios", "Usuários e Acessos"],
  ["/os/config/empresas", "Empresas"],
  ["/os/config", "Configurações"],
  ["/os/clientes", "CRM"],
  ["/os/propostas", "Propostas"],
  ["/os/contratos", "Contratos"],
  ["/os/projetos", "Projetos"],
  ["/os/ciclos", "Ciclos"],
  ["/os/tarefas", "Tarefas"],
  ["/os/pecas", "Entregáveis"],
  ["/os/mensuracao", "Mensuração"],
  ["/os/roteiros", "Roteiros IA"],
  ["/os/catalogo", "Catálogo"],
  ["/os/trabalhos", "Portfólio"],
  ["/os/docs", "Manual do Next OS"],
  ["/os/hoje", "Hoje"],
  ["/os", "Visão Geral"],
];

function pageTitleForPath(pathname) {
  return OS_PAGE_TITLES.find(([path]) => path === "/os" ? pathname === path : pathname.startsWith(path))?.[1] || "Next OS";
}

const navGroups = [
  {
    label: "Dashboard",
    defaultOpen: true,
    items: [
      { icon: Sun, label: "Hoje", to: "/os/hoje", module: "hoje" },
      { icon: LayoutDashboard, label: "Visão Geral", to: "/os", module: "visao_geral" },
    ],
  },
  {
    label: "Comercial",
    defaultOpen: true,
    items: [
      { icon: Users, label: "CRM", to: "/os/clientes", module: "clientes" },
      { icon: FileSignature, label: "Propostas", to: "/os/propostas", module: "propostas_ia" },
      { icon: FileText, label: "Contratos", to: "/os/contratos", module: "contratos" },
    ],
  },
  {
    label: "Financeiro",
    defaultOpen: true,
    items: [
      { icon: WalletCards, label: "Caixa", to: "/os/financeiro/caixa", module: "financeiro_caixa" },
      { icon: HandCoins, label: "Contas a receber", to: "/os/financeiro/receber", module: "financeiro" },
      { icon: ReceiptText, label: "Contas a pagar", to: "/os/financeiro/pagar", module: "financeiro" },
      { icon: BarChart3, label: "Relatórios", to: "/os/financeiro/relatorios", module: "financeiro" },
      { icon: Calculator, label: "Simulador de divisão", to: "/os/financeiro/simulador", module: "financeiro" },
    ],
  },
  {
    label: "Produção",
    defaultOpen: true,
    items: [
      { icon: Briefcase, label: "Projetos", to: "/os/projetos", module: "projetos" },
      { icon: RefreshCw, label: "Ciclos", to: "/os/ciclos", module: "ciclos" },
      { icon: CheckSquare, label: "Tarefas", to: "/os/tarefas", module: "tarefas" },
      { icon: Film, label: "Entregáveis", to: "/os/pecas", module: "pecas" },
      { icon: BarChart3, label: "Mensuração", to: "/os/mensuracao", module: "pecas" },
    ],
  },
  {
    label: "Inteligência",
    defaultOpen: true,
    items: [
      { icon: Sparkles, label: "Roteiros IA", to: "/os/roteiros", module: "roteiros_ia" },
      { icon: Bot, label: "Central IA", to: "/os/central-ia", anyModule: ["central_ia_producao", "central_ia_comercial"] },
    ],
  },
  {
    label: "Produtos e Portfólio",
    items: [
      { icon: BookOpen, label: "Catálogo", to: "/os/catalogo", module: "catalogo" },
      { icon: Briefcase, label: "Portfólio", to: "/os/trabalhos", module: "trabalhos" },
    ],
  },
  {
    label: "Sistema",
    items: [
      { icon: BookMarked, label: "Manual do Next OS", to: "/os/docs", module: "documentacao" },
      { icon: Settings, label: "Configurações", to: "/os/config", module: "configuracoes" },
      { icon: Users, label: "Usuários e acessos", to: "/os/config/usuarios", module: "usuarios" },
    ],
  },
];

export default function OSLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState({});
  const { pathname } = useLocation();
  const { user, papel = user?.role, canAccessModule = () => true, logout = () => {}, refreshAccess = async () => null } = useAuth();
  useEffect(() => {
    document.title = `${pageTitleForPath(pathname)} | Next`;
  }, [pathname]);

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
  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.module
        ? canAccessModule(item.module)
        : item.anyModule?.some((module) => canAccessModule(module))),
    }))
    .filter((group) => group.items.length > 0);

  const activeNavTarget = visibleGroups
    .flatMap((group) => group.items || [])
    .map((item) => item.to)
    .filter((to) => to === "/os" ? pathname === "/os" : pathname === to || pathname.startsWith(`${to}/`))
    .sort((left, right) => right.length - left.length)[0] || "";

  const isNavItemActive = (to) => activeNavTarget === to;

  const isGroupActive = (group) =>
    group.items?.some((item) => isNavItemActive(item.to));

  const toggleGroup = (label) =>
    setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }));

  const isExpanded = (group) =>
    openGroups[group.label] !== undefined
      ? openGroups[group.label]
      : group.defaultOpen || isGroupActive(group);

  // Renderiza o conteúdo diretamente para preservar o mesmo <nav> entre mudanças
  // de rota. Um componente declarado dentro de OSLayout ganha uma nova identidade
  // a cada render e fazia o navegador recriar o menu, zerando o scroll lateral.
  const renderSidebarContent = ({ navigationLabel, isCollapsed, mobileNotifications = false }) => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border p-4">
        {!isCollapsed ? <NextLogo size="sm" /> : null}
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          aria-label={isCollapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
          className="hidden rounded p-1 text-foreground/50 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 xl:flex"
        >
          {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      <nav aria-label={navigationLabel} className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {visibleGroups.map((group) => {
          if (group.single) {
            const Icon = group.icon;
            const active = isNavItemActive(group.to);
            return (
              <Link key={group.to} to={group.to} onClick={() => setMobileOpen(false)}
                title={isCollapsed ? group.label : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 ${
                  active ? "border border-next-pink/20 bg-next-pink/15 font-semibold text-next-pink" : "text-foreground/65 hover:bg-foreground/5 hover:text-foreground"
                }`}>
                <Icon className={`h-4 w-4 flex-shrink-0 ${active ? "text-next-pink" : ""}`} />
                {!isCollapsed && <span className="truncate">{group.label}</span>}
              </Link>
            );
          }

          const groupActive = isGroupActive(group);
          const expanded = !isCollapsed && isExpanded(group);

          return (
            <div key={group.label}>
              {!isCollapsed ? (
                <button type="button" onClick={() => toggleGroup(group.label)}
                  aria-expanded={expanded}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-semibold tracking-wide transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 ${
                    groupActive ? "text-next-pink" : "text-foreground/40 hover:text-foreground/70"
                  }`}>
                  <span>{group.label}</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${
                    expanded ? "rotate-180" : ""
                  }`} />
                </button>
              ) : null}
              {(expanded || isCollapsed) && (
                <div className={isCollapsed ? "" : "mt-0.5 space-y-0.5"}>
                  {group.items.map(({ icon: Icon, label, to, section }, index) => {
                    const active = isNavItemActive(to);
                    const showSection = !isCollapsed && section && section !== group.items[index - 1]?.section;
                    return (
                      <div key={to}>
                        {showSection ? (
                          <p className="px-4 pb-1 pt-3 text-[10px] font-bold uppercase tracking-[0.16em] text-foreground/30">
                            {section}
                          </p>
                        ) : null}
                        <Link to={to} onClick={() => setMobileOpen(false)}
                          title={isCollapsed ? label : undefined}
                          aria-current={active ? "page" : undefined}
                          className={`flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 ${
                            isCollapsed ? "justify-center" : "pl-4"
                          } ${
                            active ? "border border-next-pink/20 bg-next-pink/15 font-semibold text-next-pink" : "text-foreground/65 hover:bg-foreground/5 hover:text-foreground"
                          }`}>
                          <Icon className={`h-4 w-4 flex-shrink-0 ${active ? "text-next-pink" : ""}`} />
                          {!isCollapsed && <span className="min-w-0 truncate">{label}</span>}
                        </Link>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="border-t border-border p-4">
        <div className="mb-5 flex items-center justify-between gap-2">
          <ThemeToggle />
          {!isCollapsed ? <NotificationBell mobile={mobileNotifications} /> : null}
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
      <aside className={`os-desktop-sidebar hidden flex-shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-all duration-300 xl:flex ${collapsed ? "w-16" : "w-64"}`}>
        {renderSidebarContent({ navigationLabel: "Navegação principal", isCollapsed: collapsed })}
      </aside>

      {mobileOpen ? (
        <div className="os-mobile-drawer fixed inset-0 z-50 flex xl:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex w-72 flex-col border-r border-sidebar-border bg-sidebar">
            {renderSidebarContent({ navigationLabel: "Navegação mobile", isCollapsed: false, mobileNotifications: true })}
          </aside>
        </div>
      ) : null}

      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="os-mobile-topbar flex items-center gap-3 border-b border-border bg-card/95 px-4 py-3 backdrop-blur-xl xl:hidden">
          <button type="button" onClick={() => setMobileOpen(true)} aria-label="Abrir menu" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-secondary/60 text-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60">
            <Menu className="h-5 w-5" />
          </button>
          <NextLogo size="sm" />
          <div className="flex-1" />
          <NotificationBell mobile />
          <ThemeToggle />
          <span className="text-xs text-foreground/40 hidden sm:inline">{user?.full_name}</span>
        </div>

        <main className={`os-main-content flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6 ${isAIWorkspace ? "os-main-content--chat" : ""}`}>
          <Outlet />
        </main>
        <UploadStatusPanel />
      </div>
    </div>
  );
}
