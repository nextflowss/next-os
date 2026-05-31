import { Toaster } from "sonner";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter as Router, Route, Routes } from "react-router-dom";

import { queryClientInstance } from "@/lib/query-client";
import PageNotFound from "./lib/PageNotFound";
import { AuthProvider, useAuth } from "@/lib/AuthContext";
import UserNotRegisteredError from "@/components/UserNotRegisteredError";
import AppThemeProvider from "@/components/ThemeProvider";
import SiteLayout from "./components/SiteLayout";
import OSLayout from "./components/os/OSLayout";
import Home from "./pages/Home";
import Sobre from "./pages/Sobre";
import Clientes from "./pages/Clientes";
import Trabalhos from "./pages/Trabalhos";
import Produtos from "./pages/Produtos";
import Contato from "./pages/Contato";
import Quiz from "./pages/Quiz";
import EntrarOS from "./pages/EntrarOS";
import OSDashboard from "./pages/os/OSDashboard";
import OSClientes from "./pages/os/OSClientes";
import OSCatalogo from "./pages/os/OSCatalogo";
import OSCiclos from "./pages/os/OSCiclos";
import OSTarefas from "./pages/os/OSTarefas";
import OSFinanceiro from "./pages/os/OSFinanceiro";
import OSContratos from "./pages/os/OSContratos";
import OSPecas from "./pages/os/OSPecas";
import OSHoje from "./pages/os/OSHoje";
import OSRoteiros from "./pages/os/OSRoteiros";
import OSTrabalhos from "./pages/os/OSTrabalhos";
import OSCentralIA from "./pages/os/OSCentralIA";
import OSPropostas from "./pages/os/OSPropostas";
import OSRegistroIA from "./pages/os/OSRegistroIA";
import OSDocs from "./pages/os/OSDocs";
import OSConfig from "./pages/os/OSConfig";

function PrivateRoute({ children }) {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background text-foreground">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-primary" />
      </div>
    );
  }

  if (authError) {
    if (authError.type === "user_not_registered") return <UserNotRegisteredError />;
    if (authError.type === "auth_required") {
      navigateToLogin();
      return null;
    }
  }

  return children;
}

const AuthenticatedApp = () => {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route path="/" element={<Home />} />
        <Route path="/sobre" element={<Sobre />} />
        <Route path="/clientes" element={<Clientes />} />
        <Route path="/trabalhos" element={<Trabalhos />} />
        <Route path="/produtos" element={<Produtos />} />
        <Route path="/contato" element={<Contato />} />
        <Route path="/quiz" element={<Quiz />} />
      </Route>

      <Route path="/login" element={<EntrarOS />} />

      <Route
        element={
          <PrivateRoute>
            <OSLayout />
          </PrivateRoute>
        }
      >
        <Route path="/os" element={<OSDashboard />} />
        <Route path="/os/hoje" element={<OSHoje />} />
        <Route path="/os/clientes" element={<OSClientes />} />
        <Route path="/os/contratos" element={<OSContratos />} />
        <Route path="/os/catalogo" element={<OSCatalogo />} />
        <Route path="/os/ciclos" element={<OSCiclos />} />
        <Route path="/os/tarefas" element={<OSTarefas />} />
        <Route path="/os/pecas" element={<OSPecas />} />
        <Route path="/os/roteiros" element={<OSRoteiros />} />
        <Route path="/os/financeiro" element={<OSFinanceiro />} />
        <Route path="/os/trabalhos" element={<OSTrabalhos />} />
        <Route path="/os/central-ia" element={<OSCentralIA />} />
        <Route path="/os/propostas" element={<OSPropostas />} />
        <Route path="/os/registro-ia" element={<OSRegistroIA />} />
        <Route path="/os/docs" element={<OSDocs />} />
        <Route path="/os/config" element={<OSConfig />} />
      </Route>

      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};

function App() {
  return (
    <AppThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router>
            <AuthenticatedApp />
          </Router>
          <Toaster position="top-right" richColors closeButton />
        </QueryClientProvider>
      </AuthProvider>
    </AppThemeProvider>
  );
}

export default App;
