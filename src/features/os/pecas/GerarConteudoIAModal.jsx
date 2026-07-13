// @ts-nocheck
import { useState } from "react";
import { base44 } from "@/api/base44Client";
import { X, Sparkles, Save, RefreshCw, ChevronDown, ChevronUp } from "lucide-react";

const SECTIONS = [
  { key: "ideia_central",      label: "💡 Ideia Central" },
  { key: "gancho",             label: "🎣 Gancho" },
  { key: "roteiro_takes",      label: "🎬 Roteiro em Takes" },
  { key: "texto_na_tela",      label: "📝 Texto na Tela" },
  { key: "legenda",            label: "✍️ Legenda" },
  { key: "cta",                label: "📢 CTA" },
  { key: "hashtags",           label: "#️⃣ Hashtags" },
  { key: "sugestao_capa",      label: "🖼️ Sugestão de Capa" },
  { key: "direcao_visual",     label: "🎨 Direção Visual" },
  { key: "checklist_producao", label: "✅ Checklist de Produção" },
];

function buildPrompt(peca, ciclo, cliente, contrato, produto) {
  const lines = [
    `Você é um estrategista de conteúdo especialista em social media para agências digitais.`,
    `Gere conteúdo completo e detalhado para a seguinte peça de conteúdo:`,
    ``,
    `=== DADOS DA PEÇA ===`,
    `Nome: ${peca.nome_peca || "—"}`,
    `Tema/Título: ${peca.tema_titulo || "—"}`,
    `Tipo: ${peca.tipo_de_peca || "—"}`,
    `Canal: ${peca.canal || "—"}`,
    `Observações: ${peca.comentario_cliente || "—"}`,
    ``,
    `=== CLIENTE ===`,
    `Nome: ${cliente?.nome || "—"}`,
    `Segmento: ${cliente?.origem_detalhada || cliente?.observacoes || "—"}`,
    `Instagram: ${cliente?.instagram || "—"}`,
    ``,
    `=== CONTEXTO DO CICLO ===`,
    `Ciclo: ${ciclo?.nome_ciclo || "—"}`,
    `Mês referência: ${ciclo?.mes_referencia || "—"}`,
    `Observações do ciclo: ${ciclo?.observacoes_pendencias || "—"}`,
    ``,
    `=== CONTRATO / PLANO ===`,
    `Plano: ${produto || contrato?.nome_contrato || "—"}`,
    `Observações: ${contrato?.observacoes || "—"}`,
    ``,
    `Gere o conteúdo no seguinte formato JSON com as chaves exatas:`,
    `{`,
    `  "ideia_central": "texto claro e direto sobre a ideia principal da peça",`,
    `  "gancho": "frase de abertura poderosa para prender atenção nos primeiros 3 segundos",`,
    `  "roteiro_takes": "roteiro completo dividido em takes numerados (Take 1, Take 2, etc.), com descrição do que dizer e fazer em cada take",`,
    `  "texto_na_tela": "textos que aparecerão sobrepostos ao vídeo/imagem com timing sugerido",`,
    `  "legenda": "legenda completa para o post, incluindo emojis e formatação adequada ao canal",`,
    `  "cta": "chamada para ação clara e direta ao final do conteúdo",`,
    `  "hashtags": "lista de 10-15 hashtags relevantes separadas por espaço",`,
    `  "sugestao_capa": "descrição detalhada da capa/thumbnail ideal: composição, cores, tipografia, elementos visuais",`,
    `  "direcao_visual": "referências de estética, paleta de cores, ritmo de edição, efeitos e estilo visual geral",`,
    `  "checklist_producao": "lista com os itens necessários para gravar/produzir essa peça (equipamentos, cenário, figurino, props, etc.)"`,
    `}`,
    ``,
    `Responda APENAS com o JSON, sem texto antes ou depois.`,
  ];
  return lines.join("\n");
}

function Section({ label, value, onChange, multiline = true }) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div className="rounded-xl border border-border bg-secondary overflow-hidden">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <span className="text-sm font-semibold text-foreground">{label}</span>
        {collapsed ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronUp className="h-4 w-4 text-muted-foreground" />}
      </button>
      {!collapsed && (
        <div className="border-t border-border px-4 pb-4 pt-2">
          <textarea
            rows={multiline ? 4 : 2}
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
            className="w-full resize-y rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-next-pink/50 focus:outline-none placeholder:text-muted-foreground"
          />
        </div>
      )}
    </div>
  );
}

export function GerarConteudoIAModal({ open, onClose, peca, ciclo, cliente, contrato, produto, onSave }) {
  const [step, setStep] = useState("idle"); // idle | loading | done
  const [result, setResult] = useState(null);
  const [edited, setEdited] = useState(null);

  if (!open) return null;

  const handleGerar = async () => {
    setStep("loading");
    try {
      const prompt = buildPrompt(peca, ciclo, cliente, contrato, produto);
      const res = await base44.integrations.Core.InvokeLLM({
        prompt,
        model: "gpt_5_5",
        response_json_schema: {
          type: "object",
          properties: Object.fromEntries(SECTIONS.map((s) => [s.key, { type: "string" }])),
        },
      });
      setResult(res);
      setEdited({ ...res });
      setStep("done");
    } catch (err) {
      window.alert("Erro ao gerar conteúdo: " + (err.message || "tente novamente."));
      setStep("idle");
    }
  };

  const handleSave = () => {
    if (!edited) return;
    onSave({
      tema_titulo: peca.tema_titulo || edited.ideia_central?.slice(0, 80) || "",
      legenda_pronta: edited.legenda || "",
      prompt_ia: JSON.stringify(edited, null, 2),
    });
    onClose();
  };

  const updateField = (key, val) => setEdited((prev) => ({ ...prev, [key]: val }));

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-next-pink" />
            <h2 className="text-lg font-black text-foreground">Gerar conteúdo com IA</h2>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">

          {/* Context summary */}
          <div className="rounded-xl border border-border bg-secondary p-4 text-xs space-y-1">
            <p className="font-semibold text-foreground mb-1">Contexto usado pela IA</p>
            <p className="text-muted-foreground"><span className="text-foreground/70">Peça:</span> {peca?.nome_peca} · {peca?.tipo_de_peca?.replace(/_/g, " ")} · {peca?.canal}</p>
            <p className="text-muted-foreground"><span className="text-foreground/70">Cliente:</span> {cliente?.nome || "—"}</p>
            <p className="text-muted-foreground"><span className="text-foreground/70">Ciclo:</span> {ciclo?.nome_ciclo || "—"}</p>
            <p className="text-muted-foreground"><span className="text-foreground/70">Plano:</span> {produto || contrato?.nome_contrato || "—"}</p>
          </div>

          {step === "idle" && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <Sparkles className="h-10 w-10 text-next-pink/50" />
              <p className="text-sm text-muted-foreground">Clique em "Gerar" para a IA criar o conteúdo completo desta peça.</p>
            </div>
          )}

          {step === "loading" && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <RefreshCw className="h-8 w-8 animate-spin text-next-pink" />
              <p className="text-sm text-muted-foreground">Gerando conteúdo... isso pode levar alguns segundos.</p>
            </div>
          )}

          {step === "done" && edited && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground mb-2">Conteúdo gerado — edite livremente antes de salvar.</p>
              {SECTIONS.map((s) => (
                <Section
                  key={s.key}
                  label={s.label}
                  value={edited[s.key]}
                  onChange={(v) => updateField(s.key, v)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
          <button onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60">
            Fechar
          </button>
          <div className="flex gap-2">
            {step === "done" && (
              <button
                type="button"
                onClick={() => void handleGerar()}
                className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground hover:opacity-80"
              >
                <RefreshCw className="h-4 w-4" /> Regerar
              </button>
            )}
            {step !== "done" ? (
              <button
                type="button"
                onClick={() => void handleGerar()}
                disabled={step === "loading"}
                className="flex items-center gap-2 rounded-xl bg-next-pink px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {step === "loading" ? "Gerando..." : "Gerar conteúdo"}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                className="flex items-center gap-2 rounded-xl bg-green-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-green-500/90"
              >
                <Save className="h-4 w-4" /> Salvar na peça
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
