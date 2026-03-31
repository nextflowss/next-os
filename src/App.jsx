import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import SiteLayout from './components/SiteLayout';
import OSLayout from './components/os/OSLayout';
import Home from './pages/Home';
import Sobre from './pages/Sobre';
import Clientes from './pages/Clientes';
import Trabalhos from './pages/Trabalhos';
import Produtos from './pages/Produtos';
import Contato from './pages/Contato';
import Quiz from './pages/Quiz';
import EntrarOS from './pages/EntrarOS';
import OSDashboard from './pages/os/OSDashboard';
import OSClientes from './pages/os/OSClientes';
import OSCatalogo from './pages/os/OSCatalogo';
import OSCiclos from './pages/os/OSCiclos';
import OSTarefas from './pages/os/OSTarefas';
import OSFinanceiro from './pages/os/OSFinanceiro';

// Protege apenas rotas internas — redireciona para /login se não autenticado
function PrivateRoute({ children }) {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  if (authError) {
    if (authError.type === 'user_not_registered') return <UserNotRegisteredError />;
    if (authError.type === 'auth_required') { navigateToLogin(); return null; }
  }

  return children;
}

// App principal — rotas públicas abertas, rotas /os protegidas
const AuthenticatedApp = () => {
  return (
    <Routes>
      {/* Rotas públicas — sem qualquer verificação de auth */}
      <Route element={<SiteLayout />}>
        <Route path="/" element={<Home />} />
        <Route path="/sobre" element={<Sobre />} />
        <Route path="/clientes" element={<Clientes />} />
        <Route path="/trabalhos" element={<Trabalhos />} />
        <Route path="/produtos" element={<Produtos />} />
        <Route path="/contato" element={<Contato />} />
        <Route path="/quiz" element={<Quiz />} />
      </Route>

      {/* Login voluntário */}
      <Route path="/login" element={<EntrarOS />} />

      {/* Rotas internas — exigem autenticação */}
      <Route element={<PrivateRoute><OSLayout /></PrivateRoute>}>
        <Route path="/os" element={<OSDashboard />} />
        <Route path="/os/clientes" element={<OSClientes />} />
        <Route path="/os/catalogo" element={<OSCatalogo />} />
        <Route path="/os/ciclos" element={<OSCiclos />} />
        <Route path="/os/tarefas" element={<OSTarefas />} />
        <Route path="/os/financeiro" element={<OSFinanceiro />} />
      </Route>

      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};

function App() {
  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <AuthenticatedApp />
        </Router>
        <Toaster />
      </QueryClientProvider>
    </AuthProvider>
  );
}

export default App