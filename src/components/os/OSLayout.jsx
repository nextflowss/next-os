import { useState } from "react";
import { Link, useLocation, Outlet } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import {
  LayoutDashboard, Users, FileText, BookOpen, RefreshCw,
  CheckSquare, Film, DollarSign, Briefcase, BookMarked,
  Settings, ChevronLeft, ChevronRight, Menu, X, LogOut
} from "lucide-react";
import NextLogo from "../NextLogo";
import { base44 } from "@/api/base44Client";

const navItems = [
  { icon: LayoutDashboard, label: "Dashboard", to: "/os" },
  { icon: Users, label: "Leads / Clientes", to: "/os/clientes" },
  { icon: FileText, label: "Contratos", to: "/os/contratos" },
  { icon: BookOpen, label: "Catálogo", to: "/os/catalogo" },
  { icon: RefreshCw, label: "Ciclos Mensais", to: "/os/ciclos" },
  { icon: CheckSquare, label: "Tarefas", to: "/os/tarefas" },
  { icon: Film, label: "Peças de Conteúdo", to: "/os/pecas" },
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
    <div className="flex flex-col h-full">
      <div className="p-4 flex items-center justify-between border-b border-white/8">
        {!collapsed && <NextLogo size="sm" />}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="hidden lg:flex text-white/40 hover:text-white transition-colors p-1"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <nav className="flex-1 p-2 overflow-y-auto">
        {navItems.map(({ icon: Icon, label, to }) => {
          const active = pathname === to || (to !== "/os" && pathname.startsWith(to));
          return (
            <Link
              key={to}
              to={to}
              onClick={() => setMobileOpen(false)}
              title={collapsed ? label : undefined}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl mb-0.5 text-sm transition-all ${
                active
                  ? "bg-next-pink/15 text-next-pink font-semibold border border-next-pink/20"
                  : "text-white/50 hover:text-white hover:bg-white/5"
              }`}
            >
              <Icon className={`w-4 h-4 flex-shrink-0 ${active ? "text-next-pink" : ""}`} />
              {!collapsed && <span className="truncate">{label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/8">
        {user && !collapsed && (
          <div className="flex items-center gap-3 mb-3">
            <div className="w-8 h-8 rounded-full bg-next-pink/20 flex items-center justify-center text-xs font-bold text-next-pink">
              {user.full_name?.charAt(0) || "?"}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-white text-xs font-semibold truncate">{user.full_name}</p>
              <p className="text-white/30 text-[10px] capitalize">{user.role}</p>
            </div>
          </div>
        )}
        <button
          onClick={() => base44.auth.logout("/")}
          className={`flex items-center gap-2 text-white/30 hover:text-white text-xs transition-colors ${collapsed ? "justify-center" : ""}`}
        >
          <LogOut className="w-4 h-4" />
          {!collapsed && "Sair"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:flex flex-col bg-sidebar border-r border-sidebar-border transition-all duration-300 ${collapsed ? "w-16" : "w-64"} flex-shrink-0`}>
        <SidebarContent />
      </aside>

      {/* Mobile Sidebar */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 bg-sidebar border-r border-sidebar-border flex flex-col">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Mobile topbar */}
        <div className="lg:hidden flex items-center gap-3 px-4 py-3 border-b border-white/8 bg-card">
          <button onClick={() => setMobileOpen(true)} className="text-white/60">
            <Menu className="w-5 h-5" />
          </button>
          <NextLogo size="sm" />
          <div className="flex-1" />
          <span className="text-white/30 text-xs">{user?.full_name}</span>
        </div>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}