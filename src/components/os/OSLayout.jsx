import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import {
  BookMarked,
  BookOpen,
  Bot,
  Briefcase,
  ClipboardList,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Film,
  FileText,
  FileSignature,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import NextLogo from "../NextLogo";
import ThemeToggle from "../ThemeToggle";
import { base44 } from "@/api/base44Client";

const navItems = [
  { icon: Sun, label: "Hoje", to: "/os/hoje" },
  { icon: LayoutDashboard, label: "Dashboard", to: "/os" },
  { icon: Users, label: "Leads / Clientes", to: "/os/clientes" },
  { icon: FileText, label: "Contratos", to: "/os/contratos" },
  { icon: BookOpen, label: "Catálogo", to: "/os/catalogo" },
  { icon: RefreshCw, label: "Ciclos Mensais", to: "/os/ciclos" },
  { icon: CheckSquare, label: "Tarefas", to: "/os/tarefas" },
  { icon: Film, label: "Peças de Conteúdo", to: "/os/pecas" },
  { icon: Sparkles, label: "Roteiros IA", to: "/os/roteiros" },
  { icon: Bot, label: "Central IA", to: "/os/central-ia" },
  { icon: FileSignature, label: "Propostas IA", to: "/os/propostas" },
  { icon: ClipboardList, label: "Registro IA", to: "/os/registro-ia" },
  { icon: DollarSign, label: "Financeiro", to: "/os/financeiro" },
  { icon: Briefcase, label: "Trabalhos", to: "/os/trabalhos" },
  { icon: BookMarked, label: "Documentação", to: "/os/docs" },
  { icon: Settings, label: "Configurações", to: "/os/config" },
];

export default function OSLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();
  const { user } = useAuth();

  const SidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border p-4">
        {!collapsed ? <NextLogo size="sm" /> : null}
        <button
          onClick={() => setCollapsed((value) => !value)}
          className="hidden p-1 text-foreground/50 transition-colors hover:text-foreground lg:flex"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-2">
        {navItems.map(({ icon: Icon, label, to }) => {
          const active = pathname === to || (to !== "/os" && pathname.startsWith(to));
          return (
            <Link
              key={to}
              to={to}
              onClick={() => setMobileOpen(false)}
              title={collapsed ? label : undefined}
              className={`mb-0.5 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all ${
                active
                  ? "border border-next-pink/20 bg-next-pink/15 font-semibold text-next-pink"
                  : "text-foreground/65 hover:bg-foreground/5 hover:text-foreground"
              }`}
            >
              <Icon className={`h-4 w-4 flex-shrink-0 ${active ? "text-next-pink" : ""}`} />
              {!collapsed ? <span className="truncate">{label}</span> : null}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-border p-4">
        <div className="flex justify-start mb-5">
          <ThemeToggle />
        </div>
        {user && !collapsed ? (
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-next-pink/20 text-xs font-bold text-next-pink">
              {user.full_name?.charAt(0) || "?"}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-foreground">{user.full_name}</p>
              <p className="text-[10px] capitalize text-foreground/40">{user.role}</p>
            </div>
          </div>
        ) : null}
        <button
          onClick={() => base44.auth.logout("/")}
          className={`flex items-center gap-2 text-xs text-foreground/45 transition-colors hover:text-foreground ${collapsed ? "justify-center" : ""}`}
        >
          <LogOut className="h-4 w-4" />
          {!collapsed ? "Sair" : null}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      <aside className={`hidden flex-shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-all duration-300 lg:flex ${collapsed ? "w-16" : "w-64"}`}>
        <SidebarContent />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex w-72 flex-col border-r border-sidebar-border bg-sidebar">
            <SidebarContent />
          </aside>
        </div>
      ) : null}

      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="flex items-center gap-3 border-b border-border bg-card px-4 py-3 lg:hidden">
          <button onClick={() => setMobileOpen(true)} className="text-foreground/70">
            <Menu className="h-5 w-5" />
          </button>
          <NextLogo size="sm" />
          <div className="flex-1" />
          <ThemeToggle />
          <span className="text-xs text-foreground/40 hidden sm:inline">{user?.full_name}</span>
        </div>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
