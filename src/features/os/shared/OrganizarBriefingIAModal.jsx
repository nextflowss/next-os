// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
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
  { key: "resumo_cliente", label: "Resumo do mês" },
  { key: "objetivos_mes", label: "Principal prioridade" },
  { key: "temas_prioritarios", label: "Produtos, serviços e assuntos prioritários" },
  { key: "ofertas_campanhas", label: "Promoções, lançamentos ou eventos" },
  { key: "sinais_publico", label: "Situações reais do atendimento" },
  { key: "provas_diferenciais", label: "O que pode ser mostrado na gravação" },
  { key: "referencias", label: "Referências enviadas" },
  { key: "restricoes", label: "O que não pode ser falado ou mostrado" },
  { key: "estrategia_mes", label: "Direção estratégica da Next" },
  { key: "pautas_sugeridas", label: "Oportunidades de conteúdo" },
  { key: "observacoes", label: "Informações que ainda precisam ser confirmadas" },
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

export function OrganizarBriefingIAModal({ open, onClose, onSave, mode = "generic", cliente = null, ciclo = null, initialText = "", autoGenerateOnOpen = false }) {
  const [rawText, setRawText] = useState("");
  const [step, setStep] = useState("input");
  const [result, setResult] = useState(null);
  const generatingRef = useRef(false);
  const generationIdRef = useRef(0);
  const monthly = mode === "monthly";
  const fields = monthly ? MONTHLY_FIELDS : GENERIC_FIELDS;
  const monthLabel = useMemo(() => monthLabelFromCycle(ciclo), [ciclo?.mes_referencia]);

  const handleOrganizar = async (textOverride = null) => {
    const sourceText = String(typeof textOverride === "string" ? textOverride : rawText).trim();
    if (!sourceText || generatingRef.current) return;
    generatingRef.current = true;
    const requestId = ++generationIdRef.current;
    setRawText(sourceText);
    setStep("loading");
    try {
      const prompt = monthly
        ? `Você é um estrategista de conteúdo da Next. Organize a resposta real do cliente para o briefing mensal de conteúdo audiovisual e, em uma seção separada, sugira pautas que poderão alimentar o planejamento e os roteiros.

CLIENTE: ${cliente?.nome || "Não informado"}
COMPETÊNCIA: ${monthLabel || "Não informada"}

RESPOSTA / ÁUDIO TRANSCRITO DO CLIENTE:
"""
${sourceText}
"""

REGRAS:
1. Não invente preço, promoção, data, produto, evento, resultado, depoimento, prova ou informação factual que não esteja no texto.
2. Organize a resposta para que o roteirista entenda rapidamente cinco pontos: prioridade principal do mês, produtos/serviços/assuntos que o cliente quer destacar, situações reais do atendimento, o que é possível mostrar na gravação e restrições.
3. Em "objetivos_mes", registre a prioridade real informada pelo cliente em linguagem simples. Você pode classificar internamente quando fizer sentido como Alcance/Seguidores, Autoridade, Conversão/Vendas, Conexão ou Campanha/Comunicado, mas não invente um objetivo ausente.
4. Em "temas_prioritarios", registre os produtos, serviços ou assuntos citados como prioridade. Se o cliente disser mais de três, preserve todos, mas deixe claro quais parecem mais importantes apenas quando isso tiver sido explicitado.
5. Em "ofertas_campanhas", registre somente promoções, lançamentos, eventos, preços, condições e datas realmente informados. Informação comercial ausente deve permanecer ausente.
6. Em "sinais_publico", transforme as situações reais citadas no atendimento em material útil para roteiro: perguntas frequentes, reclamações, objeções, desejos e motivos de desistência. Sempre preserve o sentido original da fala do cliente.
7. Em "provas_diferenciais", registre o que pode efetivamente aparecer em cena: produto funcionando, bastidor, processo, resultado real, história de cliente, depoimento, ambiente ou pessoa disponível para participar. Não invente recursos de gravação.
8. Em "referencias", registre apenas links, perfis, vídeos, tendências ou ideias enviados pelo cliente.
9. Em "restricoes", registre preços, pessoas, assuntos, informações, promessas ou abordagens que não podem ser falados ou mostrados.
10. Em "estrategia_mes", proponha uma direção curta da Next separada dos fatos do cliente: qual objetivo priorizar, quais assuntos explorar e qual equilíbrio faz sentido entre Alcance, Autoridade, Conexão e Conversão.
11. Em "pautas_sugeridas", crie de 4 a 8 oportunidades fortes, não uma obrigação de calendário. Cada linha: "Tema/Gancho — objetivo — por que pode funcionar". Prefira qualidade a quantidade.
12. Pense segundo o Next Growth Content: ideia forte → gancho → retenção → recompensa → compartilhamento → follow/CTA quando fizer sentido. A pauta ainda não é o roteiro; não escreva takes aqui.
13. Campanha/oferta não deve dominar todo o mês automaticamente. Distribua conteúdos de crescimento, autoridade/conexão e conversão conforme o objetivo informado.
14. Se o cliente disser "preciso de sugestão", trate isso como autorização para a Next sugerir estratégia ou pauta, mas não como autorização para inventar preço, fato, prova, resultado, disponibilidade de pessoa ou condição comercial.
15. Se faltar informação factual realmente necessária para um bom roteiro, escreva em "observacoes" no máximo 3 perguntas simples que a equipe ainda precisa confirmar. Não crie um segundo briefing longo.
16. Escreva em português do Brasil, direto, simples e fácil para qualquer pessoa da equipe entender.

Retorne APENAS o JSON solicitado pelo schema, sem texto adicional.`
        : `Você é um assistente de produção de uma empresa de crescimento, marketing e tecnologia.

O cliente ou a equipe enviou a seguinte mensagem bruta. Sua tarefa é transformar esse texto em um briefing estruturado e objetivo para a equipe interna.

MENSAGEM BRUTA:
"""
${sourceText}
"""

Organize as informações nos campos solicitados. Se algum campo não foi mencionado, deixe o valor como string vazia "". Não invente informações. Seja direto e claro.

Retorne APENAS o JSON, sem texto adicional.`;

      const res = await invokeNextosAI(monthly ? "organizar-briefing-mensal" : "organizar-briefing", { prompt });
      if (requestId !== generationIdRef.current) return;
      setResult({ ...res });
      setStep("result");
    } catch (err) {
      if (requestId !== generationIdRef.current) return;
      window.alert("Erro ao organizar: " + (err?.message || "tente novamente."));
      setStep("input");
    } finally {
      if (requestId === generationIdRef.current) generatingRef.current = false;
    }
  };

  // A resposta já foi colada na tarefa. Ao abrir pelo botão
  // "Organizar e salvar com IA", começar diretamente a análise, sem pedir
  // uma segunda colagem ou outro clique. A revisão continua obrigatória.
  useEffect(() => {
    if (!open) {
      generationIdRef.current += 1;
      generatingRef.current = false;
      return;
    }
    const received = String(initialText || "").trim();
    setRawText(received);
    setResult(null);
    setStep("input");
    if (autoGenerateOnOpen && received) void handleOrganizar(received);
    // Cada abertura/cliente/ciclo reinicia a origem sem misturar outros clientes.
  }, [open, initialText, autoGenerateOnOpen, cliente?.id, ciclo?.id]);

  if (!open) return null;

  const resetAndClose = () => {
    generationIdRef.current += 1;
    generatingRef.current = false;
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
              <h2 className="text-lg font-black text-foreground">{monthly ? "Briefing estratégico do mês" : "Organizar briefing com IA"}</h2>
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
                  ? "Cole ou transcreva a resposta do cliente. A IA separa o que ele informou, o que pode ser mostrado na gravação e o que a Next deve transformar em estratégia e pautas."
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
              <p className="text-sm text-muted-foreground">{monthly ? "Organizando o mês e identificando oportunidades de conteúdo..." : "Organizando o briefing..."}</p>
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
                <Wand2 className="h-4 w-4" /> {step === "loading" ? "Organizando..." : monthly ? "Criar briefing estratégico" : "Organizar briefing"}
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
