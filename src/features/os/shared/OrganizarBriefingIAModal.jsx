// @ts-nocheck
import { useState } from "react";
import { invokeNextosAI } from "@/services/ai/nextosAIClient";
import { AudioTranscriptionButton } from "@/components/os/AudioTranscriptionButton";
import { X, Wand2, Save, RefreshCw, ClipboardPaste } from "lucide-react";

const FIELDS = [
  { key: "tipo_demanda",       label: "Tipo de demanda" },
  { key: "objetivo",           label: "Objetivo" },
  { key: "mensagem_principal", label: "Mensagem principal" },
  { key: "publico_alvo",       label: "Público-alvo" },
  { key: "oferta",             label: "Oferta (se houver)" },
  { key: "prazo",              label: "Prazo" },
  { key: "formato_peca",       label: "Formato da peça" },
  { key: "materiais",          label: "Materiais necessários" },
  { key: "referencias",        label: "Referências" },
  { key: "cta_sugerido",       label: "CTA sugerido" },
  { key: "observacoes",        label: "Observações" },
  { key: "tarefas_sugeridas",  label: "Tarefas sugeridas" },
];

function formatBriefing(data) {
  return FIELDS
    .filter((f) => data[f.key] && data[f.key].trim())
    .map((f) => `**${f.label}:** ${data[f.key].trim()}`)
    .join("\n\n");
}

const inputClass =
  "w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-next-pink/50 focus:outline-none placeholder:text-muted-foreground resize-y";

export function OrganizarBriefingIAModal({ open, onClose, onSave }) {
  const [rawText, setRawText] = useState("");
  const [step, setStep] = useState("input"); // input | loading | result
  const [result, setResult] = useState(null);

  if (!open) return null;

  const handleOrganizar = async () => {
    if (!rawText.trim()) return;
    setStep("loading");
    try {
      const res = await invokeNextosAI("organizar-briefing", { prompt: `Você é um assistente de produção de uma empresa de crescimento, marketing e tecnologia.

O cliente ou a equipe enviou a seguinte mensagem bruta. Sua tarefa é transformar esse texto em um briefing estruturado e objetivo para a equipe interna.

MENSAGEM BRUTA:
"""
${rawText}
"""

Organize as informações nos campos abaixo. Se algum campo não foi mencionado, deixe o valor como string vazia "". Não invente informações. Seja direto e claro.

Retorne APENAS o JSON, sem texto adicional.` });
      setResult({ ...res });
      setStep("result");
    } catch (err) {
      window.alert("Erro ao organizar: " + (err?.message || "tente novamente."));
      setStep("input");
    }
  };

  const handleSave = () => {
    if (!result) return;
    onSave({
      briefingFormatado: formatBriefing(result),
      tarefasSugeridas: result.tarefas_sugeridas || "",
      prazo: result.prazo || "",
    });
    onClose();
    setStep("input");
    setRawText("");
    setResult(null);
  };

  const handleClose = () => {
    onClose();
    setStep("input");
    setRawText("");
    setResult(null);
  };

  const updateField = (key, val) => setResult((prev) => ({ ...prev, [key]: val }));

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-next-pink" />
            <h2 className="text-lg font-black text-foreground">Organizar briefing com IA</h2>
          </div>
          <button onClick={handleClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">

          {/* Step: input */}
          {step !== "result" && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Cole abaixo a mensagem do cliente ou qualquer texto bagunçado. A IA vai organizar em um briefing estruturado.
              </p>
              <label className="block">
                <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Mensagem bruta</span>
                <textarea
                  rows={8}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Ex: oi, quero um post pra segunda sobre o lançamento do nosso novo produto, o preço é 297, o publico é mulheres 25-40, quero uma arte bonita com foto do produto..."
                  className={inputClass}
                />
                <div className="mt-2"><AudioTranscriptionButton disabled={step === "loading"} onTranscribed={(text) => setRawText((current) => current ? `${current} ${text}` : text)} /></div>
              </label>
            </div>
          )}

          {step === "loading" && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <RefreshCw className="h-8 w-8 animate-spin text-next-pink" />
              <p className="text-sm text-muted-foreground">Organizando o briefing...</p>
            </div>
          )}

          {/* Step: result */}
          {step === "result" && result && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">Edite os campos antes de salvar.</p>
                <button
                  type="button"
                  onClick={() => setStep("input")}
                  className="text-xs text-next-pink hover:underline"
                >
                  ← Colar novo texto
                </button>
              </div>
              {FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{f.label}</span>
                  <textarea
                    rows={f.key === "tarefas_sugeridas" || f.key === "observacoes" ? 3 : 2}
                    value={result[f.key] || ""}
                    onChange={(e) => updateField(f.key, e.target.value)}
                    className={inputClass}
                  />
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
          <button
            onClick={handleClose}
            className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60"
          >
            Fechar
          </button>
          <div className="flex gap-2">
            {step === "result" && (
              <button
                type="button"
                onClick={() => void handleOrganizar()}
                className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground hover:opacity-80"
              >
                <RefreshCw className="h-4 w-4" /> Regerar
              </button>
            )}
            {step !== "result" ? (
              <button
                type="button"
                onClick={() => void handleOrganizar()}
                disabled={step === "loading" || !rawText.trim()}
                className="flex items-center gap-2 rounded-xl bg-next-pink px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Wand2 className="h-4 w-4" />
                {step === "loading" ? "Organizando..." : "Organizar briefing"}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                className="flex items-center gap-2 rounded-xl bg-green-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-green-500/90"
              >
                <Save className="h-4 w-4" /> Salvar briefing
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
