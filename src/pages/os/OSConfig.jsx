// @ts-nocheck
import { useEffect, useState } from "react";
import { resolveNextOSData } from "@/lib/nextos";
import { CheckCircle2, Settings, TriangleAlert, Key } from "lucide-react";
import { getNextosAIHealth } from "@/services/ai/nextosAIClient";

export default function OSConfig() {
  const [diagnostics, setDiagnostics] = useState(null);
  // Armazena a chave digitada pelo usuário. Não expomos a chave existente
  // salva no backend; apenas permitimos cadastrar/atualizar.
  const [openaiConfigured, setOpenaiConfigured] = useState(null);
  const [aiHealth, setAiHealth] = useState(null);
  const [healthError, setHealthError] = useState(false);

  useEffect(() => {
    resolveNextOSData().then((data) => {
      const contractsWithoutProduct = data.contratos.filter((item) => !item.produto_catalogo_id).length;
      const cyclesWithoutContract = data.ciclos.filter((item) => !item.contrato_id).length;
      const tasksWithoutCycle = data.tarefas.filter((item) => !item.ciclo_mensal_id).length;
      const financialWithoutCycle = data.financeiro.filter((item) => !item.ciclo_mensal_id).length;
      setDiagnostics({ contractsWithoutProduct, cyclesWithoutContract, tasksWithoutCycle, financialWithoutCycle });
    });
  }, []);

  // O health não retorna segredos e informa apenas a configuração da Function Base44.
  useEffect(() => {
    async function checkOpenAI() {
      try {
        const health = await getNextosAIHealth();
        setHealthError(false);
        setAiHealth(health);
        setOpenaiConfigured(health?.openai_configured === true);
      } catch {
        setHealthError(true);
        setAiHealth(null);
        setOpenaiConfigured(null);
      }
    }
    checkOpenAI();
  }, []);

  const items = diagnostics ? [
    { label: "Contratos sem produto", value: diagnostics.contractsWithoutProduct },
    { label: "Ciclos sem contrato", value: diagnostics.cyclesWithoutContract },
    { label: "Tarefas sem ciclo", value: diagnostics.tasksWithoutCycle },
    { label: "Financeiro sem ciclo", value: diagnostics.financialWithoutCycle },
  ] : [];

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-black text-foreground">Configurações e diagnóstico</h1>
        <p className="text-muted-foreground text-sm mt-1">Verificação rápida da integridade do fluxo no Next OS</p>
      </div>

      {/* Diagnóstico */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {items.map((item) => {
          const healthy = item.value === 0;
          return (
            <div key={item.label} className="bg-card border border-border rounded-2xl p-5">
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

      <div className="bg-card border border-border rounded-2xl p-6 mt-6">
        <h2 className="text-lg font-bold text-foreground mb-3">Como interpretar</h2>
        <div className="space-y-2 text-sm text-foreground/50">
          <p>• Contratos sem produto dificultam abrir ciclos automáticos.</p>
          <p>• Ciclos sem contrato quebram o vínculo operacional e financeiro.</p>
          <p>• Tarefas sem ciclo deixam o progresso do mês sem atualização.</p>
          <p>• Registros financeiros sem ciclo perdem contexto de renovação.</p>
        </div>
      </div>

      {/* OpenAI API Key */}
      <div className="bg-card border border-border rounded-2xl p-6 mt-6">
        <div className="flex items-center gap-3 mb-4">
          <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${openaiConfigured ? "bg-green-500/10" : "bg-next-pink/10"}`}>
            <Key className={`h-4 w-4 ${openaiConfigured ? "text-green-400" : "text-next-pink"}`} />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-bold text-foreground">API OpenAI – Roteiros IA</h2>
            <p className="text-xs text-muted-foreground">Necessária para gerar roteiros de vídeo com IA</p>
          </div>
          <div>
            {openaiConfigured === null && !healthError && <span className="text-xs text-muted-foreground">Verificando...</span>}
            {healthError && <span className="text-xs font-semibold text-amber-400">Não foi possível consultar a configuração</span>}
            {openaiConfigured === true && (
              <span className="flex items-center gap-1.5 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-400">
                <CheckCircle2 className="h-3.5 w-3.5" /> Chave OpenAI configurada
              </span>
            )}
            {openaiConfigured === false && (
              <span className="flex items-center gap-1.5 rounded-full border border-amber-500/20 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-400">
                ⚠ Não configurada
              </span>
            )}
          </div>
        </div>

        {openaiConfigured === false && (
          <div className="rounded-xl border border-border bg-secondary p-4 space-y-2 text-sm">
            <p className="font-semibold text-foreground">Como configurar:</p>
            <ol className="space-y-1.5 text-muted-foreground list-decimal pl-4">
              <li>Acesse <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className="text-next-pink underline">platform.openai.com/api-keys</a> e gere sua chave</li>
              <li>Publique as functions no projeto Base44</li>
              <li>Configure <code className="rounded bg-foreground/10 px-1 text-xs">OPENAI_API_KEY</code> somente nas Secrets da Base44</li>
              <li>Recarregue esta página — o status será atualizado automaticamente</li>
            </ol>
          </div>
        )}

        {openaiConfigured === true && (
          <div className="rounded-xl border border-green-500/20 bg-green-500/5 px-4 py-3 text-xs text-green-400">
            ✓ Chave OpenAI configurada com segurança na Function Base44. Isso não confirma saldo, cota ou disponibilidade operacional da API.
          </div>
        )}

        <div className="mt-3">
          <p className="text-xs text-muted-foreground">
            🔒 A chave é armazenada somente nas Secrets da Base44 e nunca chega ao navegador.
          </p>
        </div>
      </div>
      <div className="bg-card border border-border rounded-2xl p-6 mt-6 text-sm">
        <h2 className="text-lg font-bold text-foreground mb-3">Serviços de IA</h2>
        <div className="grid gap-2 sm:grid-cols-3 text-muted-foreground">
          <p>IA Base44 — {healthError ? "configuração não consultada" : aiHealth?.base44_ai_available ? "disponível" : "indisponível"}</p>
          <p>OpenAI para roteiros — {healthError ? "configuração não consultada" : aiHealth?.openai_configured ? "chave configurada" : "não configurada"}</p>
          <p>OpenAI para transcrição — {healthError ? "configuração não consultada" : aiHealth?.transcription_configured ? "chave configurada" : "não configurada"}</p>
        </div>
      </div>
    </div>
  );
}
