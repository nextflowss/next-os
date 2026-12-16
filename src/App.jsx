import { lazy, Suspense, useEffect } from "react";
import { Toaster } from "sonner";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom";

import { queryClientInstance } from "@/lib/query-client";
import PageNotFound from "./lib/PageNotFound";
import {legacyPublicSales} from "@/services/billing/nextos-legacy-public-sales";
import { AuthProvider, useAuth } from "@/lib/AuthContext";
import UserNotRegisteredError from "@/components/UserNotRegisteredError";
import { OSLoginThemeProvider, OSUserThemeProvider, SiteThemeProvider } from "@/components/ThemeProvider";
import SiteLayout from "./components/SiteLayout";
import OSLayout from "./components/os/OSLayout";
const Home = lazy(() => import("./pages/Home"));
const Sobre = lazy(() => import("./pages/Sobre"));
const Clientes = lazy(() => import("./pages/Clientes"));
const Trabalhos = lazy(() => import("./pages/Trabalhos"));
const Produtos = lazy(() => import("./pages/Produtos"));
const Contato = lazy(() => import("./pages/Contato"));
const Quiz = lazy(() => import("./pages/Quiz"));
const CycleClientView = lazy(() => import("./pages/CycleClientView"));
const ClientPortalApp = lazy(() => import("./pages/ClientPortalApp"));
const NextOSLanding = lazy(() => import("./pages/NextOSLanding"));
const NextOSLegal = lazy(() => import("./pages/NextOSLegal"));
const NextOSActivate = lazy(() => import("./pages/NextOSActivate"));
const EntrarOS = lazy(() => import("./pages/EntrarOS"));
const OAuthConsent = lazy(() => import("./pages/OAuthConsent"));
const MetaOAuthCallback = lazy(() => import("./pages/MetaOAuthCallback"));
const GoogleOAuthCallback = lazy(() => import("./pages/GoogleOAuthCallback"));
const OSDashboard = lazy(() => import("./pages/os/OSDashboard"));
const OSSaaSDashboard = lazy(() => import("./pages/os/OSSaaSDashboard"));
const OSClientes = lazy(() => import("./pages/os/OSClientes"));
const OSCatalogo = lazy(() => import("./pages/os/OSCatalogo"));
const OSCiclos = lazy(() => import("./pages/os/OSCiclos"));
const OSTarefas = lazy(() => import("./pages/os/OSTarefas"));
const OSFinanceiro = lazy(() => import("./pages/os/OSFinanceiro"));
const OSSimuladorDivisao = lazy(() => import("./pages/os/OSSimuladorDivisao"));
const OSContratos = lazy(() => import("./pages/os/OSContratos"));
const OSPecas = lazy(() => import("./pages/os/OSPecas"));
const OSHoje = lazy(() => import("./pages/os/OSHoje"));
const OSRoteiros = lazy(() => import("./pages/os/OSRoteiros"));
const OSTrabalhos = lazy(() => import("./pages/os/OSTrabalhos"));
const OSMensuracao = lazy(() => import("./pages/os/OSMensuracao"));
const OSCentralIA = lazy(() => import("./pages/os/OSCentralIA"));
const OSPropostas = lazy(() => import("./pages/os/OSPropostas"));
const OSProjetos = lazy(() => import("./pages/os/OSProjetos"));
const OSDocs = lazy(() => import("./pages/os/OSDocs"));
const OSConfig = lazy(() => import("./pages/os/OSConfig"));
const OSOnboarding = lazy(() => import("./pages/os/OSOnboarding"));
import { AccessBackendUnavailable, AccessDenied, AccessNotReleased } from "@/components/access/AccessState";
import { redirectLegacyHostToCanonical } from "@/lib/public-origin";
import { installDiagnosticCapture, setDiagnosticTenantScope } from "@/services/diagnostics/diagnostic-events.service";
import { setPerformanceScope } from "@/services/diagnostics/performance-metrics.service";

function PrivateRoute({ children }) {
  const { isLoadingAuth, authChecked, authError, isAuthenticated, accessProfile, accessResolutionStatus } = useAuth();

  if (isLoadingAuth || !authChecked || accessResolutionStatus === "loading") {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background text-foreground">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-primary" />
      </div>
    );
  }

  if (authError) {
    if (authError.type === "user_not_registered") return <UserNotRegisteredError />;
    if (authError.type === "auth_required") return <Navigate to="/entrar" replace />;
  }

  if (!isAuthenticated) return <Navigate to="/entrar" replace />;
  if (accessResolutionStatus === "backend_error") return <AccessBackendUnavailable />;
  if (accessResolutionStatus === "denied" || accessProfile?.status !== "ativo") return <AccessNotReleased />;
  if (accessResolutionStatus !== "allowed") return <AccessBackendUnavailable />;

  return children;
}

function ModuleRoute({ module, anyOf, children, allowBillingRecovery = false }) {
  const { accessResolutionStatus, canAccessModule, billingRecoveryOnly } = useAuth();
  const modules = anyOf || [module];
  if (billingRecoveryOnly && !allowBillingRecovery) return <Navigate to="/os/config/assinatura" replace />;
  return accessResolutionStatus === "allowed" && modules.some((item) => canAccessModule(item)) ? children : <AccessDenied />;
}

function PlatformAdminRoute({ children }) {
  const { accessResolutionStatus, isPlatformAdmin, billingRecoveryOnly } = useAuth();
  if (billingRecoveryOnly) return <Navigate to="/os/config/assinatura" replace />;
  return accessResolutionStatus === "allowed" && isPlatformAdmin ? children : <AccessDenied />;
}

// Uma troca de perfil/empresa remonta apenas as conversas IA.
// Nunca reutilizar estado visual da empresa anterior enquanto o novo acesso resolve.
function ScopedAIPage({ component: Component }) {
  const { empresaId, user } = useAuth();
  return <Component key={`${empresaId || ""}:${user?.id || ""}`} />;
}

function FinanceHomeRedirect() {
  const { canAccessModule } = useAuth();
  return <Navigate to={canAccessModule("financeiro_caixa") ? "/os/financeiro/caixa" : "/os/financeiro/receber"} replace />;
}

function OSHome() {
  const { canAccessModule, isAdmin, onboardingStatus, billingRecoveryOnly } = useAuth();
  if (billingRecoveryOnly) return <Navigate to="/os/config/assinatura" replace />;
  if (isAdmin && onboardingStatus === "pendente") return <Navigate to="/os/onboarding" replace />;
  if (canAccessModule("visao_geral")) return <OSDashboard />;
  if (canAccessModule("clientes")) return <Navigate to="/os/clientes" replace />;
  if (canAccessModule("propostas_ia")) return <Navigate to="/os/propostas" replace />;
  const first = ["hoje", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia", "contratos", "financeiro", "catalogo", "trabalhos", "documentacao"]
    .find((module) => canAccessModule(module));
  const paths = { hoje: "/os/hoje", projetos: "/os/projetos", ciclos: "/os/ciclos", tarefas: "/os/tarefas", pecas: "/os/pecas", roteiros_ia: "/os/roteiros", contratos: "/os/contratos", financeiro: canAccessModule("financeiro_caixa") ? "/os/financeiro/caixa" : "/os/financeiro/receber", catalogo: "/os/catalogo/servicos", trabalhos: "/os/trabalhos", documentacao: "/os/docs" };
  return first ? <Navigate to={paths[first]} replace /> : <AccessDenied />;
}

function RouteLoader() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background text-foreground">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-primary" />
    </div>
  );
}

const AuthenticatedApp = () => {
  return (
    <Suspense fallback={<RouteLoader />}>
      <Routes>
      <Route element={<SiteThemeProvider><SiteLayout /></SiteThemeProvider>}>
        <Route path="/" element={<Home />} />
        <Route path="/sobre" element={<Sobre />} />
        <Route path="/clientes" element={<Clientes />} />
        <Route path="/trabalhos" element={<Trabalhos />} />
        <Route path="/produtos" element={<Produtos />} />
        <Route path="/contato" element={<Contato />} />
        <Route path="/quiz" element={<Quiz />} />
      </Route>

      <Route path="/oauth/consent" element={<OSLoginThemeProvider><OAuthConsent /></OSLoginThemeProvider>} />
      <Route path="/oauth/meta/callback" element={<OSLoginThemeProvider><MetaOAuthCallback /></OSLoginThemeProvider>} />
      <Route path="/oauth/google/callback" element={<OSLoginThemeProvider><GoogleOAuthCallback /></OSLoginThemeProvider>} />
      <Route path="/next-os" element={<OSLoginThemeProvider><NextOSLanding sales={legacyPublicSales} /></OSLoginThemeProvider>} />
      <Route path="/next-os/privacidade" element={<OSLoginThemeProvider><NextOSLegal type="privacy" /></OSLoginThemeProvider>} />
      <Route path="/next-os/termos" element={<OSLoginThemeProvider><NextOSLegal type="terms" /></OSLoginThemeProvider>} />
      <Route path="/next-os/ativar" element={<OSLoginThemeProvider><NextOSActivate sales={legacyPublicSales} /></OSLoginThemeProvider>} />
      <Route path="/portal" element={<OSLoginThemeProvider><ClientPortalApp /></OSLoginThemeProvider>} />
      <Route path="/acompanhar/:token" element={<OSLoginThemeProvider><CycleClientView /></OSLoginThemeProvider>} />
      <Route path="/entrar" element={<OSLoginThemeProvider><EntrarOS /></OSLoginThemeProvider>} />
      <Route path="/next-os/entrar" element={<Navigate to="/entrar" replace />} />

      <Route
        element={
          <PrivateRoute>
            <OSUserThemeProvider>
              <OSLayout />
            </OSUserThemeProvider>
          </PrivateRoute>
        }
      >
        <Route path="/os" element={<OSHome />} />
        <Route path="/os/saas" element={<PlatformAdminRoute><OSSaaSDashboard /></PlatformAdminRoute>} />
        <Route path="/os/hoje" element={<ModuleRoute module="hoje"><OSHoje /></ModuleRoute>} />
        <Route path="/os/clientes" element={<ModuleRoute module="clientes"><OSClientes /></ModuleRoute>} />
        <Route path="/os/contratos" element={<ModuleRoute module="contratos"><OSContratos /></ModuleRoute>} />
        <Route path="/os/catalogo" element={<ModuleRoute module="catalogo"><OSCatalogo mode="servicos" /></ModuleRoute>} />
        <Route path="/os/catalogo/servicos" element={<ModuleRoute module="catalogo"><OSCatalogo mode="servicos" /></ModuleRoute>} />
        <Route path="/os/catalogo/produtos" element={<ModuleRoute module="catalogo"><OSCatalogo mode="produtos" /></ModuleRoute>} />
        <Route path="/os/projetos" element={<ModuleRoute module="projetos"><OSProjetos /></ModuleRoute>} />
        <Route path="/os/ciclos" element={<ModuleRoute module="ciclos"><OSCiclos /></ModuleRoute>} />
        <Route path="/os/tarefas" element={<ModuleRoute module="tarefas"><OSTarefas /></ModuleRoute>} />
        <Route path="/os/pecas" element={<ModuleRoute module="pecas"><OSPecas /></ModuleRoute>} />
        <Route path="/os/roteiros" element={<ModuleRoute module="roteiros_ia"><ScopedAIPage component={OSRoteiros} /></ModuleRoute>} />
        <Route path="/os/financeiro" element={<ModuleRoute module="financeiro"><FinanceHomeRedirect /></ModuleRoute>} />
        <Route path="/os/financeiro/caixa" element={<ModuleRoute module="financeiro_caixa"><OSFinanceiro /></ModuleRoute>} />
        <Route path="/os/financeiro/receber" element={<ModuleRoute module="financeiro"><OSFinanceiro /></ModuleRoute>} />
        <Route path="/os/financeiro/pagar" element={<ModuleRoute module="financeiro"><OSFinanceiro /></ModuleRoute>} />
        <Route path="/os/financeiro/relatorios" element={<ModuleRoute module="financeiro"><OSFinanceiro /></ModuleRoute>} />
        <Route path="/os/financeiro/simulador" element={<ModuleRoute module="financeiro"><OSSimuladorDivisao /></ModuleRoute>} />
        <Route path="/os/trabalhos" element={<PlatformAdminRoute><OSTrabalhos /></PlatformAdminRoute>} />
        <Route path="/os/mensuracao" element={<ModuleRoute module="pecas"><OSMensuracao /></ModuleRoute>} />
        <Route path="/os/central-ia" element={<ModuleRoute anyOf={["central_ia_producao", "central_ia_comercial"]}><ScopedAIPage component={OSCentralIA} /></ModuleRoute>} />
        <Route path="/os/propostas" element={<ModuleRoute module="propostas_ia"><ScopedAIPage component={OSPropostas} /></ModuleRoute>} />
        <Route path="/os/docs" element={<ModuleRoute module="documentacao"><OSDocs /></ModuleRoute>} />
        <Route path="/os/onboarding" element={<ModuleRoute module="configuracoes"><OSOnboarding /></ModuleRoute>} />
        <Route path="/os/config" element={<ModuleRoute module="configuracoes"><OSConfig /></ModuleRoute>} />
        <Route path="/os/config/eventos" element={<ModuleRoute module="configuracoes"><OSConfig initialSection="eventos" /></ModuleRoute>} />
        <Route path="/os/config/assinatura" element={<ModuleRoute module="configuracoes" allowBillingRecovery><OSConfig initialSection="assinatura" /></ModuleRoute>} />
        <Route path="/os/config/usuarios" element={<ModuleRoute module="usuarios"><OSConfig initialSection="usuarios" /></ModuleRoute>} />
        <Route path="/os/config/empresas" element={<ModuleRoute module="configuracoes"><OSConfig initialSection="empresas" /></ModuleRoute>} />
      </Route>

        <Route path="*" element={<PageNotFound />} />
      </Routes>
    </Suspense>
  );
};

function CanonicalDomainRedirect() {
  useEffect(() => { redirectLegacyHostToCanonical(); }, []);
  return null;
}

function DiagnosticMonitor() {
  const { accessProfile, user } = useAuth();
  useEffect(() => {
    setDiagnosticTenantScope(accessProfile?.empresa_id || "");
    setPerformanceScope(accessProfile?.status === "ativo" ? accessProfile?.empresa_id : "", user?.id || accessProfile?.id || "");
  }, [accessProfile?.empresa_id, accessProfile?.status, accessProfile?.id, user?.id]);
  useEffect(() => installDiagnosticCapture(), []);
  return null;
}

function App() {
  return (
    <AuthProvider>
      <DiagnosticMonitor />
      <CanonicalDomainRedirect />
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <AuthenticatedApp />
        </Router>
        <Toaster position="top-right" richColors closeButton
          offset={{ top: "calc(24px + env(safe-area-inset-top, 0px))", right: "calc(24px + env(safe-area-inset-right, 0px))", left: "calc(24px + env(safe-area-inset-left, 0px))" }}
          mobileOffset={{ top: "max(64px, calc(16px + env(safe-area-inset-top, 0px)))", right: "calc(16px + env(safe-area-inset-right, 0px))", left: "calc(16px + env(safe-area-inset-left, 0px))" }}
        />
      </QueryClientProvider>
    </AuthProvider>
  );
}

export default App;
