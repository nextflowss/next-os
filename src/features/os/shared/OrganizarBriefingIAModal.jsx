// @ts-nocheck
import { useMemo, useState } from "react";
import { invokeNextosAI } from "@/services/ai/nextosAIClient";
import { AudioTranscriptionButton } from "@/components/os/AudioTranscriptionButton";
import { X, Wand2, Save, RefreshCw } from "lucide-react";

const GENERIC_FIELDS = [
  { key: "tipo_demanda", label: "Tipo de demanda" },
  { key: "objetivo", label: "Objetivo" },
  { key: "mensagem_principal", label: "Mensagem principal" },
  { key: "publico_alvo", label: "Público-alvo" },
  { key: "oferta", label: "Oferta (se houver)" },
  { key: "prazo", label: "Prazo" },
  { key: "formato_peca", label: "Formato do entregável" },
  { key: "materiais", label: "Materiais necessários" },
  { key: "referencias", label: "Referências" },
  { key: "cta_sugerido", label: "CTA sugerido" },
  { key: "observacoes", label: "Observações" },
  { key: "tarefas_sugeridas", label: "Tarefas sugeridas" },
];

const MONTHLY_FIELDS = [
  { key: "resumo_cliente", label: "Resumo do que o cliente trouxe" },
  { key: "objetivos_mes", label: "Objetivos do mês" },
  { key: "temas_prioritarios", label: "Temas prioritários" },
  { key: "posicionamento_desejado", label: "Como a marca quer ser lembrada" },
  { key: "provas_diferenciais", label: "Diferenciais / provas mencionadas" },
  { key: "dores_publico", label: "Dores do público" },
  { key: "duvidas_publico", label: "Dúvidas do público" },
  { key: "desejos_publico", label: "Desejos do público" },
  { key: "ofertas_campanhas", label: "Ofertas e campanhas" },
  { key: "datas_importantes", label: "Datas e eventos importantes" },
  { key: "novidades", label: "Novidades e avisos" },
  { key: "duvidas_frequentes", label: "Dúvidas frequentes do público" },
  { key: "referencias", label: "Referências enviadas" },
  { key: "restricoes", label: "Restrições / o que evitar" },
  { key: "pautas_sugeridas", label: "Pautas sugeridas pela Next / IA" },
  { key: "observacoes", label: "Observações" },
];

function nonEmpty(data, key) {
  return String(data?.[key] || "").trim();
}

function formatGenericBriefing(data) {
  return GENERIC_FIELDS
    .filter((field) => nonEmpty(data, field.key))
    .map((field) => `**${field.label}:** ${nonEmpty(data, field.key)}`)
    .join("\n\n");
}

function formatMonthlyBriefing(data, monthLabel = "") {
  const clientFields = MONTHLY_FIELDS.filter((field) => !["pautas_sugeridas", "observacoes"].includes(field.key));
  const clientContent = clientFields
    .filter((field) => nonEmpty(data, field.key))
    .map((field) => `**${field.label}:** ${nonEmpty(data, field.key)}`)
    .join("\n\n");
  const pautas = nonEmpty(data, "pautas_sugeridas");
  const observacoes = nonEmpty(data, "observacoes");
  return [
    `## Briefing mensal${monthLabel ? ` — ${monthLabel}` : ""}`,
    "### Informações coletadas do cliente",
    clientContent || "Nenhum insumo objetivo foi identificado na mensagem.",
    pautas ? `### Pautas sugeridas pela Next / IA\n${pautas}\n\n> Sugestões criadas a partir dos insumos acima. Revisar na etapa de planejamento antes de produzir roteiros.` : "",
    observacoes ? `### Observações\n${observacoes}` : "",
  ].filter(Boolean).join("\n\n");
}

function monthLabelFromCycle(ciclo) {
  const ref = String(ciclo?.mes_referencia || "");
  const match = /^(\d{4})-(\d{2})$/.exec(ref);
  if (!match) return ref;
  return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

const inputClass = "w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-next-pink/50 focus:outline-none placeholder:text-muted-foreground resize-y";

export function OrganizarBriefingIAModal({ open, onClose, onSave, mode = "generic", cliente = null, ciclo = null }) {
  const [rawText, setRawText] = useState("");
  const [step, setStep] = useState("input");
  const [result, setResult] = useState(null);
  const monthly = mode === "monthly";
  const fields = monthly ? MONTHLY_FIELDS : GENERIC_FIELDS;
  const monthLabel = useMemo(() => monthLabelFromCycle(ciclo), [ciclo?.mes_referencia]);

  if (!open) return null;

  const handleOrganizar = async () => {
    if (!rawText.trim()) return;
    setStep("loading");
    try {
      const prompt = monthly
        ? `Você é um estrategista de conteúdo da Next. Organize a resposta real do cliente para o briefing mensal de conteúdo audiovisual e, em uma seção separada, sugira pautas que poderão alimentar o planejamento e os roteiros.

CLIENTE: ${cliente?.nome || "Não informado"}
COMPETÊNCIA: ${monthLabel || "Não informada"}

RESPOSTA / ÁUDIO TRANSCRITO DO CLIENTE:
"""
${rawText}
"""

REGRAS:
1. Não invente preço, promoção, data, produto, evento, resultado, depoimento ou informação factual que não esteja no texto.
2. Nos campos de informações do cliente, registre somente o que foi efetivamente informado. Se faltar, use string vazia "".
3. Em "pautas_sugeridas", você pode criar de 6 a 10 ideias com base nos insumos recebidos. Separe uma ideia por linha no formato "Título — ângulo — objetivo".
4. As pautas são recomendações estratégicas da Next/IA, não declarações do cliente.
5. Se o cliente disser como quer ser lembrado, registre isso em "posicionamento_desejado" sem transformar a fala em slogan. Se citar experiência, processo, atendimento, resultado, especialização, conveniência ou outro motivo concreto para ser escolhido, registre em "provas_diferenciais".
6. Organize os sinais reais do público nos campos "dores_publico", "duvidas_publico" e "desejos_publico". Não invente dores, dúvidas ou desejos que não possam ser inferidos com segurança a partir do que o cliente disse. Quando houver inferência estratégica da Next/IA, deixe isso claro em "observacoes".
7. Em "pautas_sugeridas", use o Framework Estratégico de Roteiros Next como raciocínio: Norte de posicionamento → Estado do público (Dor/Dúvida/Desejo) → Pilar editorial (Técnico/Autoridade/Conexão/Objeção) → Tensão de atenção → Ação. Para cada pauta sugerida, use o formato "Título — estado — pilar — ângulo — objetivo".
8. Varie os pilares editoriais no conjunto. Não gere uma lista inteira só de conteúdo técnico ou comercial, salvo quando o briefing exigir isso. Use posicionamento e provas como norte sem inventar diferencial, liderança, pioneirismo ou resultado.
9. Priorize ideias que possam virar vídeos curtos, campanhas do mês e roteiros. Evite ideias genéricas ou repetitivas.
10. Se o briefing estiver pobre, sugira pautas seguras baseadas apenas no contexto disponível e registre em observações o que ainda precisa ser perguntado ao cliente.
11. Escreva em português do Brasil, direto e operacional.

Retorne APENAS o JSON solicitado pelo schema, sem texto adicional.`
        : `Você é um assistente de produção de uma empresa de crescimento, marketing e tecnologia.

O cliente ou a equipe enviou a seguinte mensagem bruta. Sua tarefa é transformar esse texto em um briefing estruturado e objetivo para a equipe interna.

MENSAGEM BRUTA:
"""
${rawText}
"""

Organize as informações nos campos solicitados. Se algum campo não foi mencionado, deixe o valor como string vazia "". Não invente informações. Seja direto e claro.

Retorne APENAS o JSON, sem texto adicional.`;

      const res = await invokeNextosAI(monthly ? "organizar-briefing-mensal" : "organizar-briefing", { prompt });
      setResult({ ...res });
      setStep("result");
    } catch (err) {
      window.alert("Erro ao organizar: " + (err?.message || "tente novamente."));
      setStep("input");
    }
  };

  const resetAndClose = () => {
    onClose();
    setStep("input");
    setRawText("");
    setResult(null);
  };

  const handleSave = () => {
    if (!result) return;
    if (monthly) {
      onSave({
        briefingFormatado: formatMonthlyBriefing(result, monthLabel),
        pautasSugeridas: result.pautas_sugeridas || "",
        checklist: [
          "Solicitar briefing mensal ao cliente",
          "Receber resposta do cliente",
          "Organizar briefing e validar informações",
          "Revisar pautas sugeridas antes do planejamento",
        ].join("\n"),
      });
    } else {
      onSave({
        briefingFormatado: formatGenericBriefing(result),
        tarefasSugeridas: result.tarefas_sugeridas || "",
        prazo: result.prazo || "",
      });
    }
    resetAndClose();
  };

  const updateField = (key, value) => setResult((previous) => ({ ...previous, [key]: value }));

  return (
    <div className="os-modal-overlay fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={resetAndClose}>
      <div className="flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-next-pink" />
            <div>
              <h2 className="text-lg font-black text-foreground">{monthly ? "Briefing mensal e pautas com IA" : "Organizar briefing com IA"}</h2>
              {monthly && (cliente?.nome || monthLabel) ? <p className="mt-0.5 text-xs text-muted-foreground">{cliente?.nome || "Cliente"}{monthLabel ? ` · ${monthLabel}` : ""}</p> : null}
            </div>
          </div>
          <button onClick={resetAndClose} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {step !== "result" ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {monthly
                  ? "Cole ou transcreva a resposta do cliente. A IA separa os fatos do briefing e gera pautas sugeridas para o planejamento do mês."
                  : "Cole abaixo a mensagem do cliente ou qualquer texto bagunçado. A IA vai organizar em um briefing estruturado."}
              </p>
              {monthly ? (
                <div className="rounded-xl border border-next-cyan/20 bg-next-cyan/5 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  As pautas geradas aparecem separadas das informações do cliente. Revise as sugestões antes de seguir para o planejamento e os roteiros.
                </div>
              ) : null}
              <label className="block">
                <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Resposta do cliente</span>
                <textarea
                  rows={8}
                  value={rawText}
                  onChange={(event) => setRawText(event.target.value)}
                  placeholder={monthly ? "Cole aqui a resposta do WhatsApp ou transcreva o áudio do cliente..." : "Cole aqui a mensagem recebida..."}
                  className={inputClass}
                />
                <div className="mt-2"><AudioTranscriptionButton disabled={step === "loading"} onTranscribed={(text) => setRawText((current) => current ? `${current} ${text}` : text)} /></div>
              </label>
            </div>
          ) : null}

          {step === "loading" ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <RefreshCw className="h-8 w-8 animate-spin text-next-pink" />
              <p className="text-sm text-muted-foreground">{monthly ? "Organizando briefing e preparando pautas..." : "Organizando o briefing..."}</p>
            </div>
          ) : null}

          {step === "result" && result ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <p className="text-xs text-muted-foreground">Revise os campos antes de salvar na tarefa.</p>
                <button type="button" onClick={() => setStep("input")} className="shrink-0 text-xs text-next-pink hover:underline">← Colar novo texto</button>
              </div>
              {fields.map((field) => (
                <label key={field.key} className="block">
                  <span className={`mb-1 block text-xs uppercase tracking-widest ${field.key === "pautas_sugeridas" ? "text-next-cyan" : "text-muted-foreground"}`}>{field.label}</span>
                  <textarea
                    rows={["pautas_sugeridas", "tarefas_sugeridas", "observacoes"].includes(field.key) ? 4 : 2}
                    value={result[field.key] || ""}
                    onChange={(event) => updateField(field.key, event.target.value)}
                    className={inputClass}
                  />
                </label>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
          <button onClick={resetAndClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60">Fechar</button>
          <div className="flex gap-2">
            {step === "result" ? <button type="button" onClick={() => void handleOrganizar()} className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground hover:opacity-80"><RefreshCw className="h-4 w-4" /> Regerar</button> : null}
            {step !== "result" ? (
              <button type="button" onClick={() => void handleOrganizar()} disabled={step === "loading" || !rawText.trim()} className="flex items-center gap-2 rounded-xl bg-next-pink px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                <Wand2 className="h-4 w-4" /> {step === "loading" ? "Organizando..." : monthly ? "Organizar e sugerir pautas" : "Organizar briefing"}
              </button>
            ) : (
              <button type="button" onClick={handleSave} className="flex items-center gap-2 rounded-xl bg-green-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-green-500/90"><Save className="h-4 w-4" /> Salvar na tarefa</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
