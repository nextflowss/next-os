// @ts-nocheck
import { useEffect, useState } from "react";
import { resolveNextOSData } from "@/lib/nextos";
import { CheckCircle2, Settings, TriangleAlert } from "lucide-react";

export default function OSConfig() {
  const [diagnostics, setDiagnostics] = useState(null);

  useEffect(() => {
    resolveNextOSData().then((data) => {
      const contractsWithoutProduct = data.contratos.filter((item) => !item.produto_catalogo_id).length;
      const cyclesWithoutContract = data.ciclos.filter((item) => !item.contrato_id).length;
      const tasksWithoutCycle = data.tarefas.filter((item) => !item.ciclo_mensal_id).length;
      const financialWithoutCycle = data.financeiro.filter((item) => !item.ciclo_mensal_id).length;
      setDiagnostics({ contractsWithoutProduct, cyclesWithoutContract, tasksWithoutCycle, financialWithoutCycle });
    });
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
        <h1 className="text-3xl font-black text-white">Configurações e diagnóstico</h1>
        <p className="text-white/40 text-sm mt-1">Verificação rápida da integridade do fluxo no Next OS</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {items.map((item) => {
          const healthy = item.value === 0;
          return (
            <div key={item.label} className="bg-card border border-border rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                {healthy ? <CheckCircle2 className="w-5 h-5 text-green-400" /> : <TriangleAlert className="w-5 h-5 text-yellow-400" />}
                <Settings className="w-4 h-4 text-white/20" />
              </div>
              <p className="text-white/40 text-xs mb-1">{item.label}</p>
              <p className="text-2xl font-black text-white">{item.value}</p>
            </div>
          );
        })}
      </div>

      <div className="bg-card border border-border rounded-2xl p-6 mt-6">
        <h2 className="text-lg font-bold text-white mb-3">Como interpretar</h2>
        <div className="space-y-2 text-sm text-white/45">
          <p>• Contratos sem produto dificultam abrir ciclos automáticos.</p>
          <p>• Ciclos sem contrato quebram o vínculo operacional e financeiro.</p>
          <p>• Tarefas sem ciclo deixam o progresso do mês sem atualização.</p>
          <p>• Registros financeiros sem ciclo perdem contexto de renovação.</p>
        </div>
      </div>
    </div>
  );
}
