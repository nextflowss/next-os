import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import SiteLayout from "@/components/SiteLayout";
import Home from "@/pages/Home";
import Sobre from "@/pages/Sobre";
import Clientes from "@/pages/Clientes";
import Produtos from "@/pages/Produtos";
import Trabalhos from "@/pages/Trabalhos";
import "@/index.css";

const pages = new Set(["/", "/sobre", "/clientes", "/produtos", "/trabalhos"]);
const onInstitutionalDocument = pages.has(window.location.pathname);
const separateDocuments = new Set(["/contato", "/quiz", "/next-os", "/entrar"]);
const query = new QueryClient();

function DocumentBoundary() {
  const { pathname } = useLocation();
  const canHandoff = onInstitutionalDocument && separateDocuments.has(pathname);
  useEffect(() => {
    // Only a client-side link from this bundle may leave it. If an ingress
    // misroutes that URL back to this HTML, never attempt a second handoff.
    if (canHandoff) window.location.assign(pathname);
  }, [canHandoff, pathname]);
  return <main className="min-h-screen bg-background px-6 py-20 text-foreground">
    <h1 className="text-xl font-bold">{canHandoff ? "Abrindo página" : "Página não disponível"}</h1>
    {!canHandoff && <p><a href="/">Voltar para o início</a></p>}
  </main>;
}

createRoot(document.getElementById("root")).render(
  <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} disableTransitionOnChange storageKey="next-site-theme">
    <QueryClientProvider client={query}>
      <BrowserRouter>
        <Routes>
          <Route element={<SiteLayout />}>
            <Route path="/" element={<Home />} />
            <Route path="/sobre" element={<Sobre />} />
            <Route path="/clientes" element={<Clientes />} />
            <Route path="/produtos" element={<Produtos />} />
            <Route path="/trabalhos" element={<Trabalhos />} />
          </Route>
          <Route path="*" element={<DocumentBoundary />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </ThemeProvider>
);
