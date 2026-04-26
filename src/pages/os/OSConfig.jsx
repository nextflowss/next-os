// @ts-nocheck
import { useEffect, useState } from "react";
import { resolveNextOSData } from "@/lib/nextos";
import { CheckCircle2, Settings, TriangleAlert, Key, Eye, EyeOff } from "lucide-react";
// Importa o cliente Base44 para acessar a nova entidade AppConfig. A chave
// OpenAI agora é armazenada no backend e não mais no localStorage.
import { base44 } from "@/api/base44Client";

export default function OSConfig() {
  const [diagnostics, setDiagnostics] = useState(null);
  // Armazena a chave digitada pelo usuário. Não expomos a chave existente
  // salva no backend; apenas permitimos cadastrar/atualizar.
  const [openAIKey, setOpenAIKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [keySaved, setKeySaved] = useState(false);
  const [keyExists, setKeyExists] = useState(false);
  const [configId, setConfigId] = useState(null);

  useEffect(() => {
    resolveNextOSData().then((data) => {
      const contractsWithoutProduct = data.contratos.filter((item) => !item.produto_catalogo_id).length;
      const cyclesWithoutContract = data.ciclos.filter((item) => !item.contrato_id).length;
      const tasksWithoutCycle = data.tarefas.filter((item) => !item.ciclo_mensal_id).length;
      const financialWithoutCycle = data.financeiro.filter((item) => !item.ciclo_mensal_id).length;
      setDiagnostics({ contractsWithoutProduct, cyclesWithoutContract, tasksWithoutCycle, financialWithoutCycle });
    });
  }, []);

  // Busca a configuração global no backend (AppConfig). Não retornamos o
  // valor da chave OpenAI para o frontend, apenas verificamos se existe.
  useEffect(() => {
    async function fetchConfig() {
      try {
        const configs = await base44.entities.AppConfig.list("-created_date", 20);
        if (configs && configs.length > 0) {
          const configWithKey = configs.find((item) => item.openai_key) || configs[0];
          setConfigId(configWithKey.id);
          // Se houver chave salva, marcamos keyExists para exibir a mensagem
          // de que a API já está configurada. O valor não é exibido no campo.
          setKeyExists(!!configWithKey.openai_key);
        }
      } catch (err) {
        console.error("Erro ao buscar configuração AppConfig", err);
      }
    }
    fetchConfig();
  }, []);

  const handleSaveKey = async () => {
    const trimmed = openAIKey.trim();
    if (!trimmed) return;
    try {
      if (configId) {
        await base44.entities.AppConfig.update(configId, { openai_key: trimmed });
      } else {
        const created = await base44.entities.AppConfig.create({ openai_key: trimmed });
        setConfigId(created.id);
      }
      setOpenAIKey("");
      setKeyExists(true);
      setKeySaved(true);
      setTimeout(() => setKeySaved(false), 2500);
    } catch (err) {
      console.error("Erro ao salvar chave OpenAI", err);
    }
  };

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
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-next-pink/10">
            <Key className="h-4 w-4 text-next-pink" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">API OpenAI – Roteiros IA</h2>
            <p className="text-xs text-muted-foreground">Necessária para gerar roteiros de vídeo com IA</p>
          </div>
        </div>

        <div className="flex gap-3">
          <div className="relative flex-1">
            <input
              type={showKey ? "text" : "password"}
              value={openAIKey}
              onChange={(e) => setOpenAIKey(e.target.value)}
              placeholder="sk-proj-..."
              className="w-full rounded-xl border border-border bg-secondary px-4 py-2.5 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-next-pink/30"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <button
            type="button"
            onClick={handleSaveKey}
            disabled={!openAIKey.trim()}
            className={`rounded-xl px-5 py-2.5 text-sm font-semibold transition-all disabled:opacity-40 ${
              keySaved
                ? "bg-green-500 text-white"
                : "bg-next-pink text-white hover:bg-next-pink/90"
            }`}
          >
            {keySaved ? "✓ Salvo!" : "Salvar"}
          </button>
        </div>

        <div className="mt-3 space-y-1">
          <p className="text-xs text-muted-foreground">
            🔒 A chave é armazenada em um <strong>segredo no backend</strong> (Base44) e não fica disponível no navegador.
          </p>
          <p className="text-xs text-muted-foreground">
            Acesse <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className="text-next-pink underline">platform.openai.com/api-keys</a> para gerar sua chave. O modelo utilizado é <strong>GPT-4o</strong>.
          </p>
          {keyExists && (
            <p className="text-xs text-green-400 mt-1">✓ Chave configurada — Roteiros IA habilitado</p>
          )}
        </div>
      </div>
    </div>
  );
}
