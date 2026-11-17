// @ts-nocheck
import { useEffect, useState } from "react";
import { authorizedDataService } from "@/services/access/access.service";
import { CheckCircle2, Settings, TriangleAlert, Key, Activity } from "lucide-react";
import { getNextosAIHealth, getNextosAIUsageSummary } from "@/services/ai/nextosAIClient";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import UsuariosAcessosPanel from "@/features/os/usuarios/UsuariosAcessosPanel";
import EmpresasPanel from "@/features/os/empresas/EmpresasPanel";
import { CompanyLegalSettingsPanel } from "@/features/os/contratos/CompanyLegalSettingsPanel";
import { SocialIntegrationsPanel } from "@/features/os/config/SocialIntegrationsPanel";
import { GoogleWorkspacePanel } from "@/features/os/config/GoogleWorkspacePanel";
import { DiagnosticEventsPanel } from "@/features/os/config/DiagnosticEventsPanel";
import { WhatsAppIntegrationPanel } from "@/features/os/config/WhatsAppIntegrationPanel";
import { AgencyHoursPanel } from "@/features/os/config/AgencyHoursPanel";
import { SubscriptionPanel } from "@/features/os/config/SubscriptionPanel";
import { WorkspaceDataSupportPanel } from "@/features/os/config/WorkspaceDataSupportPanel";
import { ChevronRight } from "lucide-react";
import { creditProgressTone, formatCompactCredits } from "@/lib/ai-credits";

export default function OSConfig({ initialSection = "diagnostico" }) {
  const { canAccessModule, isAdmin, isPlatformAdmin, empresaNome, empresaPlano } = useAuth();
  const [diagnostics, setDiagnostics] = useState(null);
  const [openaiConfigured, setOpenaiConfigured] = useState(null);
  const [aiUsage, setAiUsage] = useState(null);
  const [healthError, setHealthError] = useState(false);

  useEffect(() => {
    if (initialSection !== "diagnostico") return;
    authorizedDataService.listResources(
      ["Contrato", "CicloMensal", "Tarefa", "Financeiro"],
      { Contrato: "-created_date", CicloMensal: "-created_date", Tarefa: "ordem", Financeiro: "-created_date" },
    ).then((records) => {
      const contratos = records.Contrato.filter((item) => item.arquivado !== true);
      const ciclos = records.CicloMensal.filter((item) => item.arquivado !== true);
      const tarefas = records.Tarefa.filter((item) => item.arquivado !== true);
      const financeiro = records.Financeiro.filter((item) => item.arquivado !== true);
      setDiagnostics({
        contractsWithoutProduct: contratos.filter((item) => !item.produto_catalogo_id).length,
        cyclesWithoutContract: ciclos.filter((item) => !item.contrato_id).length,
        tasksWithoutCycle: tarefas.filter((item) => !item.ciclo_mensal_id).length,
        financialWithoutContract: financeiro.filter((item) => !item.contrato_id).length,
      });
    }).catch(() => setDiagnostics(null));
  }, [initialSection]);

  // O health não retorna segredos e informa apenas a configuração da Function Base44.
  useEffect(() => {
    if (initialSection !== "diagnostico") return;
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
  }, [initialSection]);

  useEffect(() => {
    if (initialSection !== "diagnostico" || !window.location.hash) return undefined;
    const targetId = decodeURIComponent(window.location.hash.slice(1));
    const timer = window.setTimeout(() => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    return () => window.clearTimeout(timer);
  }, [initialSection]);

  const items = diagnostics ? [
    { label: "Contratos sem produto", value: diagnostics.contractsWithoutProduct },
    { label: "Ciclos sem contrato", value: diagnostics.cyclesWithoutContract },
    { label: "Tarefas sem ciclo", value: diagnostics.tasksWithoutCycle },
    { label: "Financeiro sem contrato", value: diagnostics.financialWithoutContract },
  ] : [];
  const creditPercent = aiUsage?.creditQuotaConfigured && !aiUsage?.creditUnlimited
    ? Number(aiUsage?.creditUsagePercent || 0)
    : 0;
  const creditTone = creditProgressTone(creditPercent);
  const estimatedAICredits = Number(aiUsage?.estimatedAICreditsUsed || 0);
  const estimatedAICostUsd = Number(aiUsage?.estimatedAICostUsd || 0);
  const estimatedCreditComplete = aiUsage?.estimatedAICreditMeasurementComplete !== false;
  const businessIntegrationsAvailable = ["business", "pro", "pro_max", "interno"].includes(String(empresaPlano || "").toLowerCase());
  const creditBarClass = creditTone === "danger"
    ? "bg-red-400"
    : creditTone === "warning"
      ? "bg-amber-400"
      : "bg-next-cyan";

  if (initialSection === "eventos") return isAdmin ? <DiagnosticEventsPanel /> : (
    <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
      A Central de Eventos é exclusiva dos administradores.
    </div>
  );
  if (initialSection === "usuarios") return <UsuariosAcessosPanel />;
  if (initialSection === "assinatura") return isAdmin ? <SubscriptionPanel /> : <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">A assinatura só pode ser administrada por um administrador da empresa.</div>;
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

      {isAdmin ? (
        <Link to="/os/onboarding" className="mb-3 flex items-center justify-between rounded-2xl border border-next-pink/20 bg-next-pink/5 p-5 hover:border-next-pink/40">
          <div><p className="font-bold text-foreground">Configuração inicial</p><p className="mt-1 text-xs text-muted-foreground">Revisar o checklist de ativação da empresa e integrações.</p></div>
          <span className="text-sm font-semibold text-next-pink">Abrir</span>
        </Link>
      ) : null}

      {isAdmin ? (
        <Link to="/os/config/assinatura" className="mb-3 flex items-center justify-between rounded-2xl border border-next-cyan/20 bg-next-cyan/5 p-5 hover:border-next-cyan/40">
          <div><p className="font-bold text-foreground">Minha assinatura</p><p className="mt-1 text-xs text-muted-foreground">Consultar plano, próxima cobrança e gerenciar pagamento no Stripe.</p></div>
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

      {isAdmin ? <WorkspaceDataSupportPanel /> : null}

      {isAdmin ? <CompanyLegalSettingsPanel /> : null}

      {isAdmin ? <AgencyHoursPanel /> : null}

      <GoogleWorkspacePanel />

      {businessIntegrationsAvailable ? <SocialIntegrationsPanel /> : null}

      {businessIntegrationsAvailable ? <WhatsAppIntegrationPanel /> : null}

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

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Uso de IA neste mês</p>
            <p className="mt-1 text-2xl font-black text-foreground">{aiUsage ? Number(aiUsage.calls || 0).toLocaleString("pt-BR") : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">interações registradas</p>
          </div>

          <div className="rounded-xl border border-next-cyan/20 bg-next-cyan/[0.04] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Créditos de IA consumidos</p>
            <p className="mt-1 text-2xl font-black text-foreground">{aiUsage ? formatCompactCredits(estimatedAICredits) : "—"}</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Medição por custo equivalente do modelo. 1 crédito representa US$ 0,005 de consumo padrão.
            </p>
            {!estimatedCreditComplete ? (
              <p className="mt-2 text-xs font-semibold text-amber-400">Medição parcial: existe uso histórico de modelo sem tabela de custo reconhecida.</p>
            ) : null}
            {isPlatformAdmin && aiUsage ? (
              <p className="mt-2 text-[11px] text-muted-foreground">Custo API estimado: US$ {estimatedAICostUsd.toFixed(4)}</p>
            ) : null}
          </div>

          {isPlatformAdmin ? (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Franquia do plano</p>
              {aiUsage?.creditUnlimited ? (
                <>
                  <p className="mt-1 text-sm font-bold text-foreground">Sem bloqueio técnico</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">Workspace interno sem limite comercial.</p>
                </>
              ) : aiUsage?.creditQuotaConfigured ? (
                <>
                  <div className="mt-1 flex items-end justify-between gap-3">
                    <p className="text-sm font-bold text-foreground">{formatCompactCredits(aiUsage?.creditUsedCredits || 0)} de {formatCompactCredits(aiUsage?.creditQuotaCredits || 0)} créditos</p>
                    <span className="text-xs font-semibold text-muted-foreground">{Math.round(creditPercent)}%</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
                    <div className={`h-full rounded-full transition-all ${creditBarClass}`} style={{ width: `${Math.min(100, creditPercent)}%` }} />
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">{formatCompactCredits(aiUsage?.creditRemainingCredits || 0)} créditos disponíveis neste mês.</p>
                </>
              ) : (
                <p className="mt-1 text-xs leading-5 text-muted-foreground">Nenhuma proteção técnica configurada para este plano.</p>
              )}
            </div>
          ) : null}
        </div>
        <div className="mt-3">
          <p className="text-xs text-muted-foreground">Créditos de IA são medidos pelo custo equivalente da API. Ao atingir 100% da franquia mensal, novas gerações são bloqueadas no backend.</p>
        </div>
      </div>
    </div>
  );
}
