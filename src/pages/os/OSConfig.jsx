// @ts-nocheck
import { useEffect, useState } from "react";
import { resolveNextOSData } from "@/lib/nextos";
import { CheckCircle2, Settings, TriangleAlert, Key, Activity } from "lucide-react";
import { getNextosAIHealth, getNextosAIUsageSummary } from "@/services/ai/nextosAIClient";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import UsuariosAcessosPanel from "@/features/os/usuarios/UsuariosAcessosPanel";
import EmpresasPanel from "@/features/os/empresas/EmpresasPanel";
import { CompanyLegalSettingsPanel } from "@/features/os/contratos/CompanyLegalSettingsPanel";
import { SocialIntegrationsPanel } from "@/features/os/config/SocialIntegrationsPanel";
import { GoogleWorkspacePanel } from "@/features/os/config/GoogleWorkspacePanel";
import DiagnosticEventsPanel from "@/features/os/config/DiagnosticEventsPanel";
import { DiagnosticEventsPanel } from "@/features/os/config/DiagnosticEventsPanel";
import { Activity, ChevronRight } from "lucide-react";

export default function OSConfig({ initialSection = "diagnostico" }) {
  const { canAccessModule, isAdmin, isPlatformAdmin, empresaNome } = useAuth();
  const [diagnostics, setDiagnostics] = useState(null);
  const [openaiConfigured, setOpenaiConfigured] = useState(null);
  const [aiUsage, setAiUsage] = useState(null);
  const [healthError, setHealthError] = useState(false);

  useEffect(() => {
    resolveNextOSData().then((data) => {
      const contractsWithoutProduct = data.contratos.filter((item) => !item.produto_catalogo_id).length;
      const cyclesWithoutContract = data.ciclos.filter((item) => !item.contrato_id).length;
      const tasksWithoutCycle = data.tarefas.filter((item) => !item.ciclo_mensal_id).length;
      const financialWithoutContract = data.financeiro.filter((item) => !item.contrato_id).length;
      setDiagnostics({ contractsWithoutProduct, cyclesWithoutContract, tasksWithoutCycle, financialWithoutContract });
    });
  }, []);

  // O health não retorna segredos e informa apenas a configuração da Function Base44.
  useEffect(() => {
    async function checkOpenAI() {
      try {
        const [health, usage] = await Promise.all([
          getNextosAIHealth(),
          getNextosAIUsageSummary().catch(() => null),
        ]);
        setHealthError(false);
        setOpenaiConfigured(health?.openai_configured === true);
        setAiUsage(usage);
      } catch {
        setHealthError(true);
        setOpenaiConfigured(null);
      }
    }
    checkOpenAI();
  }, []);

  const items = diagnostics ? [
    { label: "Contratos sem produto", value: diagnostics.contractsWithoutProduct },
    { label: "Ciclos sem contrato", value: diagnostics.cyclesWithoutContract },
    { label: "Tarefas sem ciclo", value: diagnostics.tasksWithoutCycle },
    { label: "Financeiro sem contrato", value: diagnostics.financialWithoutContract },
  ] : [];

  if (initialSection === "eventos") return isAdmin ? <DiagnosticEventsPanel /> : (
    <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
      A Central de Eventos é exclusiva dos administradores.
    </div>
  );
  if (initialSection === "eventos") return isAdmin ? <DiagnosticEventsPanel /> : <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">A Central de Eventos é exclusiva dos administradores.</div>;
  if (initialSection === "usuarios") return <UsuariosAcessosPanel />;
  if (initialSection === "empresas") return isPlatformAdmin ? <EmpresasPanel /> : <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Esta área é exclusiva do Super Admin da plataforma.</div>;

  return (
    <div className="os-page">
      <div className="os-page-header mb-6">
        <h1 className="text-2xl sm:text-3xl font-black text-foreground">Configurações e diagnóstico</h1>
        <p className="text-muted-foreground text-sm mt-1">{empresaNome ? `${empresaNome} · ` : ""}Verificação rápida da integridade do fluxo no Next OS</p>
      </div>

      {isPlatformAdmin ? (
        <Link to="/os/config/empresas" className="mb-3 flex items-center justify-between rounded-2xl border border-next-cyan/20 bg-next-cyan/5 p-5 hover:border-next-cyan/40">
          <div><p className="font-bold text-foreground">Empresas da plataforma</p><p className="mt-1 text-xs text-muted-foreground">Criar, acompanhar e suspender workspaces independentes.</p></div>
          <span className="text-sm font-semibold text-next-cyan">Abrir</span>
        </Link>
      ) : null}

      {canAccessModule("usuarios") ? (
        <Link to="/os/config/usuarios" className="mb-6 flex items-center justify-between rounded-2xl border border-next-pink/20 bg-next-pink/5 p-5 hover:border-next-pink/40">
          <div><p className="font-bold text-foreground">Usuários e acessos</p><p className="mt-1 text-xs text-muted-foreground">Administrar autorizações, papéis, módulos e status.</p></div>
          <span className="text-sm font-semibold text-next-pink">Abrir</span>
        </Link>
      ) : null}

      {isAdmin ? (
        <Link to="/os/config/eventos" className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-next-cyan/40 sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-next-cyan/10 text-next-cyan"><Activity className="h-5 w-5" /></div>
            <div>
              <p className="font-bold text-foreground">Central de Eventos</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Erros registrados, histórico, tentativas, códigos e acompanhamento das correções.</p>
            </div>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
        </Link>
      ) : null}

      {isAdmin ? (
        <Link to="/os/config/eventos" className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5 transition hover:border-next-cyan/40">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-next-cyan/10 text-next-cyan"><Activity className="h-5 w-5" /></div>
            <div className="min-w-0">
              <p className="font-bold text-foreground">Central de Eventos</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Investigar falhas de upload, rede, tarefas, automações e integrações, com códigos e histórico por empresa.</p>
            </div>
          </div>
          <span className="shrink-0 text-xs font-semibold text-next-cyan">Abrir</span>
        </Link>
      ) : null}

      {isAdmin ? (
        <Link to="/os/config/eventos" className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-amber-400/20 bg-amber-400/[0.04] p-4 transition hover:border-amber-400/40 sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <TriangleAlert className="h-5 w-5 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <p className="font-bold text-foreground">Central de Eventos</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Investigar erros, consultar códigos técnicos e acompanhar a resolução de falhas.</p>
            </div>
          </div>
          <span className="shrink-0 text-xs font-semibold text-next-cyan">Abrir</span>
        </Link>
      ) : null}

      {/* Diagnóstico */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {items.map((item) => {
          const healthy = item.value === 0;
          return (
            <div key={item.label} className="os-config-card bg-card border border-border rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                {healthy ? <CheckCircle2 className="w-5 h-5 text-green-400" /> : <TriangleAlert className="w-5 h-5 text-yellow-400" />}
                <Settings className="w-4 h-4 text-foreground/20" />
              </div>
              <p className="text-muted-foreground text-xs mb-1">{item.label}</p>
              <p className="text-2xl font-black text-foreground">{item.value}</p>
            </div>
          );
        })}
      </div>

      <div className="os-config-card bg-card border border-border rounded-2xl p-6 mt-6">
        <h2 className="text-lg font-bold text-foreground mb-3">Como interpretar</h2>
        <div className="space-y-2 text-sm text-foreground/50">
          <p>• Contratos sem produto dificultam abrir ciclos automáticos.</p>
          <p>• Ciclos sem contrato quebram o vínculo operacional e financeiro.</p>
          <p>• Tarefas sem ciclo deixam o progresso do mês sem atualização.</p>
          <p>• Registros financeiros podem existir antes do ciclo, mas devem permanecer vinculados ao contrato comercial.</p>
        </div>
      </div>

      {isAdmin ? <CompanyLegalSettingsPanel /> : null}

      <GoogleWorkspacePanel />

      <SocialIntegrationsPanel />

      {/* Status sanitizado da configuração OpenAI no backend. */}
      <div className="os-config-card bg-card border border-border rounded-2xl p-6 mt-6">
        <div className="flex items-center gap-3 mb-4">
          <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${openaiConfigured ? "bg-green-500/10" : "bg-next-pink/10"}`}>
            <Key className={`h-4 w-4 ${openaiConfigured ? "text-green-400" : "text-next-pink"}`} />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-bold text-foreground">OpenAI configurada no ambiente</h2>
            <p className="text-xs text-muted-foreground">Status sanitizado informado pela Function Base44</p>
          </div>
          <div>
            {openaiConfigured === null && !healthError && <span className="text-xs text-muted-foreground">Verificando...</span>}
            {healthError && <span className="text-xs font-semibold text-amber-400">Não foi possível consultar a configuração</span>}
            {openaiConfigured === true && (
              <span className="flex items-center gap-1.5 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-400">
                <CheckCircle2 className="h-3.5 w-3.5" /> Sim
              </span>
            )}
            {openaiConfigured === false && (
              <span className="flex items-center gap-1.5 rounded-full border border-amber-500/20 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-400">
                ⚠ Não
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Uso de IA neste mês</p>
            <p className="mt-1 text-2xl font-black text-foreground">{aiUsage ? Number(aiUsage.calls || 0).toLocaleString("pt-BR") : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">interações registradas</p>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Medição técnica</p>
            <p className="mt-1 text-sm font-bold text-foreground">{aiUsage ? `${Number(aiUsage.totalTokens || 0).toLocaleString("pt-BR")} tokens` : "Aguardando dados"}</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">A franquia comercial de créditos será aplicada sobre esta medição quando os limites por plano forem definidos.</p>
          </div>
        </div>
        <div className="mt-3">
          <p className="text-xs text-muted-foreground">O status não confirma saldo, cota ou disponibilidade operacional da API.</p>
        </div>
      </div>
    </div>
  );
}
