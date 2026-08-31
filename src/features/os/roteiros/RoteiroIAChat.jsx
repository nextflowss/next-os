// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Copy, Download, Send, Loader2, Trash2, Printer, User, Pencil, Save, X } from "lucide-react";
import { sendMessageToAgent, parseAgentResponse, getSavedRoteiros, saveRoteiros, clearRoteiros } from "./roteiroAgent";
import { exportPDFCliente, exportPDFVideomaker, parseRoteirosFromText } from "./exportRoteirosPDF";
import { getNextosAIHealth } from "@/services/ai/nextosAIClient";
import { salvarRoteirosGeradosPeca } from "@/commands/producao/peca.commands";
import { IdeiaCard, printRoteiroCliente, printRoteiroVideomaker } from "./RoteiroCard";
import { associateConversaContext, downloadConversationText, getConversaById, getOrCreateConversa, loadMessages, makeConversationTitle, saveMessage, updateConversa, archiveAndNew } from "./conversaIAService";
import MessageActions from "./MessageActions";
import { unwrapCommandResult } from "@/services/core/command-result";
import { AudioTranscriptionButton } from "@/components/os/AudioTranscriptionButton";
import { AIMessageContent } from "@/components/os/AIMessageContent";
import { normalizeAIContent } from "@/services/ai/aiResponse";
import { useCiclosMensais, useClientes, useEnsureDriveStructureMutation, usePecas } from "@/hooks/next-os/useNextOS";
import { driveService } from "@/services/drive/drive.service";
import { safeErrorLog } from "@/lib/safe-error";
import { AIAssistantAvatar } from "@/components/os/AIAssistantAvatar";
import { authorizedDataService } from "@/services/access/access.service";

const WELCOME_MESSAGE = {
  role: "assistant",
  content: "Oi! 👋 O que vamos criar?\n\nSe quiser, comece com:\n• nicho ou segmento\n• produto principal\n• canal (Reels, TikTok, Stories, Shorts...)\n• quantidade de vídeos\n\nEu pergunto o restante só se precisar.",
};

function MessageBubble({ msg, onCopy, copiedId, msgId, clienteNome, canal, pdfPreviewOptions }) {
  const isUser = msg.role === "user";

  return (
    <div className={`flex gap-2 items-end ${isUser ? "flex-row-reverse" : ""}`}>
      {isUser
        ? <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-next-pink"><User className="h-4 w-4 text-white" /></div>
        : <AIAssistantAvatar />}
      <div className="flex flex-col gap-1" style={{ maxWidth: "92%" }}>
        <div className={`os-ai-message rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? "os-ai-message--user rounded-tr-sm bg-next-pink text-white"
            : "os-ai-message--assistant rounded-tl-sm bg-secondary text-foreground"
        }`}>
          {isUser
            ? <p className="whitespace-pre-wrap break-words">{msg.content}</p>
            : <AIMessageContent content={msg.content} />}
        </div>
        {!isUser && onCopy && (
          <MessageActions
            content={msg.content}
            clienteNome={clienteNome}
            canal={canal}
            copiedId={copiedId}
            msgId={msgId}
            onCopy={onCopy}
            pdfPreviewOptions={pdfPreviewOptions}
          />
        )}
        {isUser && onCopy && (
          <button
            type="button"
            onClick={() => onCopy(msg.content, msgId, false)}
            className="flex items-center gap-1 self-end rounded-lg border border-next-pink/30 bg-next-pink/10 px-2 py-1 text-[10px] font-semibold text-next-pink hover:bg-next-pink/20"
          >
            <Copy className="h-2.5 w-2.5" />
            {copiedId === msgId ? "Copiada!" : "Copiar"}
          </button>
        )}
      </div>
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="flex gap-3">
      <AIAssistantAvatar />
      <div className="rounded-2xl rounded-tl-sm bg-secondary px-4 py-3">
        <div className="flex gap-1.5 items-center">
          <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink [animation-delay:-0.3s]" />
          <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink [animation-delay:-0.15s]" />
          <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink" />
        </div>
      </div>
    </div>
  );
}

export function RoteiroIAChat({ clienteId = "", cicloId = "", pecaId, pecaNome, clienteNome, cicloNome, canal, tipoPeca, produto, onRoteirosSalvos, showHeader = true, activeConversaId = null, onConversaChange }) {
  // null = verificando, true = chave configurada, false = configuração pendente ou consulta indisponível
  const [configured, setConfigured] = useState(null);
  const [healthError, setHealthError] = useState(false);
  const [conversaId, setConversaId] = useState(null);
  const [conversa, setConversa] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const [msgOrder, setMsgOrder] = useState(0);
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [roteiros, setRoteiros] = useState(null);
  const [briefing, setBriefing] = useState("");
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const [companyBranding, setCompanyBranding] = useState({});
  const [roteiroEditorOpen, setRoteiroEditorOpen] = useState(false);
  const [roteiroDraft, setRoteiroDraft] = useState("");
  const [roteiroEditorError, setRoteiroEditorError] = useState("");
  const [savingRevision, setSavingRevision] = useState(false);
  const clientes = useClientes().data || [];
  const ciclos = useCiclosMensais().data || [];
  const pecas = usePecas().data || [];
  const ensureDriveStructure = useEnsureDriveStructureMutation();

  const handleCopy = (content, id, shouldNormalize = true) => {
    const copyContent = shouldNormalize ? normalizeAIContent(content) : String(content ?? "");
    navigator.clipboard.writeText(copyContent)
      .then(() => { setCopiedId(id); setTimeout(() => setCopiedId(null), 1800); })
      .catch(() => { setCopiedId("error_" + id); setTimeout(() => setCopiedId(null), 1800); });
  };
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    let active = true;
    authorizedDataService.getCompanyBranding()
      .then((branding) => { if (active) setCompanyBranding(branding || {}); })
      .catch(() => { if (active) setCompanyBranding({}); });
    return () => { active = false; };
  }, []);

  // O health da Function Base44 informa apenas configuração; não confirma saldo ou cota.
  useEffect(() => {
    async function checkStatus() {
      try {
        const health = await getNextosAIHealth();
        setHealthError(false);
        setConfigured(Boolean(health?.openai_configured));
      } catch {
        setHealthError(true);
        setConfigured(false);
      }
    }
    checkStatus();
  }, []);

  // Carrega conversa ao montar (activeConversaId controlado pelo pai via key={chatKey})
  useEffect(() => {
    async function initConversa() {
      setLoadingHistory(true);
      try {
        let current;
        if (activeConversaId) {
          // Conversa específica selecionada/lembrada. Se ela não existir mais,
          // cai com segurança para a conversa ativa válida do mesmo contexto.
          try {
            current = await getConversaById(activeConversaId);
            setConversaId(activeConversaId);
          } catch {
            current = await getOrCreateConversa({ clienteId, cicloId, pecaId });
            setConversaId(current.id);
          }
        } else if (clienteId || cicloId || pecaId) {
          // Busca ou cria conversa ativa para o contexto conhecido.
          current = await getOrCreateConversa({ clienteId, cicloId, pecaId });
          setConversaId(current.id);
        } else {
          // A tela de Roteiros IA já nasce pronta para uso: reutiliza a conversa
          // avulsa ativa mais recente ou cria uma nova quando ainda não existir.
          current = await getOrCreateConversa({});
          setConversaId(current.id);
        }

        if (!current) return;
        const shouldAssociateKnownContext = Boolean(clienteId) && (
          !current.cliente_id
          || (cicloId && !current.ciclo_mensal_id)
          || (pecaId && !current.peca_conteudo_id)
        );
        if (shouldAssociateKnownContext) {
          const associated = await associateConversaContext(current.id, { clienteId, cicloId, pecaId });
          current = { ...current, ...associated };
        }

        setConversa(current);
        const msgs = await loadMessages(current.id);
        if (msgs.length > 0) {
          setMessages(msgs.map((m) => ({ role: m.role, content: m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo })));
          setMsgOrder(msgs.length);
        }
        onConversaChange?.(current.id, current);
      } catch (e) {
        console.error("Erro ao inicializar conversa", safeErrorLog(e, "Inicializacao da conversa indisponivel."));
        setError(e.message || "Não foi possível carregar a conversa.");
      } finally {
        setLoadingHistory(false);
      }
    }
    initConversa();
  }, []);

  const conversationHasClient = Boolean(conversa?.cliente_id);

  // Carrega roteiros salvos se existirem
  useEffect(() => {
    if (!pecaId) return;
    const saved = getSavedRoteiros(pecaId);
    if (saved) {
      setRoteiros(saved.ideias);
      setBriefing(saved.resumo_briefing || "");
    }
  }, [pecaId]);

  // Scroll automático
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading, roteiros]);

  // Contexto inicial da peça
  const getContextMessage = () => {
    if (!pecaNome) return null;
    const parts = [`Estou gerando roteiros para o entregável: "${pecaNome}"`];
    if (clienteNome) parts.push(`Cliente: ${clienteNome}`);
    if (cicloNome) parts.push(`Ciclo: ${cicloNome}`);
    if (canal) parts.push(`Canal: ${canal}`);
    if (tipoPeca) parts.push(`Tipo de entregável: ${tipoPeca}`);
    if (produto) parts.push(`Produto: ${produto}`);
    return parts.join(" | ");
  };

  const hasStrongNewGenerationIntent = (text = "") => {
    const normalized = text.toLowerCase();
    return /(^|\s)(gere|gerar|crie|criar|faça|fazer|quero|preciso|monte|montar|produza|gera|cria)(\s|\S){0,80}(\d+\s*(vídeo|video|roteiro|ideia)|roteiros|vídeos|videos|ideias)/i.test(normalized)
      || /(nova\s+gera[cç][aã]o|gerar\s+do\s+zero|come[cç]ar\s+do\s+zero|roteiros\s+novos|novos\s+roteiros)/i.test(normalized);
  };

  const buildCleanGenerationMessage = (text) => {
    const contextPrefix = getContextMessage();
    const base = contextPrefix ? `${contextPrefix}\n\n${text}` : text;
    return `${base}\n\nINSTRUÇÃO TÉCNICA DO SISTEMA:\nEsta é uma NOVA GERAÇÃO DO ZERO. Ignore qualquer roteiro, numeração, ideia ou resposta anterior desta conversa. Comece obrigatoriamente em **Vídeo 1** e siga em ordem. Aplique o checklist anti-genérico e use cenas graváveis em ambiente real. Para Reels/vídeo curto até 40s, use 2–3 takes e no máximo cerca de 85 palavras faladas no total; para Stories/Storytelling curto, use 1–2 takes e seja ainda mais enxuto. CTA é opcional e, quando existir, deve ser uma frase curta que não repete o último take. O objetivo concreto do vídeo vem antes do posicionamento: use posicionamento apenas como guardrail de coerência, sem inserir discurso de marca, atributos ou diferenciais que o briefing não pediu.`;
  };

  const isRejectedRevisionRequest = (text = "") => /(?:não gostei|nao gostei|péssim|pessim|tá ruim|ta ruim|ficou ruim|refaz|refaça|refaca|faz outra|faça outra|faca outra|gera outra|gere outra|mais humano|mais curta|mais curto|fora de posicionamento|sem noção|sem nocao)/i.test(String(text));

  const buildRejectedRevisionHistory = (apiBase = []) => {
    const contextPrefix = getContextMessage();
    const userBrief = apiBase
      .filter((message) => message.role === "user")
      .map((message, index) => `Pedido/correção ${index + 1}: ${message.content}`)
      .join("\n\n");
    const content = `${contextPrefix ? `${contextPrefix}\n\n` : ""}BRIEFING E CORREÇÕES VÁLIDAS DO USUÁRIO:\n${userBrief}\n\nINSTRUÇÃO TÉCNICA DO SISTEMA:\nAs versões anteriores do assistente foram REJEITADAS. Não reutilize títulos, ganchos, frases, estrutura narrativa ou justificativas dessas versões. Preserve somente os fatos do briefing e as correções explícitas do usuário. Crie uma solução nova, mais curta, natural e direta. Respeite rigorosamente orçamento de palavras, quantidade de takes e CTA opcional.`;
    return [{ role: "user", content }];
  };

  const durationSecondsFromText = (text = "", fallback = 40) => {
    const normalized = String(text).toLowerCase();
    const match = normalized.match(/(?:até\s*)?(\d{1,3})\s*(?:s|seg|segs|segundo|segundos)\b/i);
    if (match) return Number(match[1]);
    const minuteMatch = normalized.match(/(\d+(?:[.,]\d+)?)\s*(?:min|minuto|minutos)\b/i);
    if (minuteMatch) return Math.round(Number(minuteMatch[1].replace(",", ".")) * 60);
    return fallback;
  };

  const requestedDurationSeconds = (text = "") => durationSecondsFromText(text, 40);
  const hasExplicitDuration = (text = "") => /(?:\d{1,3}\s*(?:s|seg|segs|segundo|segundos)\b|\d+(?:[.,]\d+)?\s*(?:min|minuto|minutos)\b)/i.test(String(text));

  const requestedFormat = (text = "") => {
    const source = `${tipoPeca || ""} ${canal || ""} ${text || ""}`.toLowerCase();
    if (/stories?|storys?|storytelling/.test(source)) return "stories";
    if (/reels?|tiktok|shorts?|video_curto|vídeo curto|video curto/.test(source)) return "short";
    return "short";
  };

  const formatForVideo = (video = {}, text = "") => {
    const source = `${video?.formato || ""} ${tipoPeca || ""} ${canal || ""}`.toLowerCase();
    if (/stories?|storys?|storytelling/.test(source)) return "stories";
    if (/reels?|tiktok|shorts?|video_curto|vídeo curto|video curto/.test(source)) return "short";
    return requestedFormat(text);
  };

  const takeRangeForVideo = (video = {}, text = "") => {
    const format = formatForVideo(video, text);
    const seconds = hasExplicitDuration(text)
      ? requestedDurationSeconds(text)
      : durationSecondsFromText(video?.duracao_alvo, format === "stories" ? 20 : 40);
    if (format === "stories") return { min: 1, max: 2 };
    if (seconds <= 40) return { min: 2, max: 3 };
    return { min: 1, max: null };
  };

  const hasInvalidTakeCountForFormat = (content = "", originalText = "") => {
    const videos = parseRoteirosFromText(content);
    if (!videos.length) return false;
    return videos.some((video) => {
      const range = takeRangeForVideo(video, originalText);
      const count = Array.isArray(video.takes) ? video.takes.length : 0;
      if (count < range.min) return true;
      return Number.isFinite(range.max) ? count > range.max : false;
    });
  };

  const countSpokenWords = (text = "") => String(text || "")
    .replace(/^\s*(?:Fala|Narração)\s*:\s*/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  const spokenWordBudgetForVideo = (video = {}, originalText = "") => {
    const format = formatForVideo(video, originalText);
    const explicit = hasExplicitDuration(originalText);
    let seconds = explicit
      ? requestedDurationSeconds(originalText)
      : durationSecondsFromText(video?.duracao_alvo, format === "stories" ? 20 : 40);
    if (format === "stories" && !explicit) seconds = Math.min(seconds || 20, 25);
    if (seconds > 40) return null;
    return Math.max(20, Math.ceil(seconds * 2.15));
  };

  const hasOverlongSpokenCopy = (content = "", originalText = "") => {
    const videos = parseRoteirosFromText(content);
    if (!videos.length) return false;
    return videos.some((video) => {
      const format = formatForVideo(video, originalText);
      const takes = Array.isArray(video.takes) ? video.takes : [];
      const takeCounts = takes.map((take) => countSpokenWords(take?.fala));
      const ctaWords = countSpokenWords(video?.cta?.fala);
      const totalWords = takeCounts.reduce((sum, value) => sum + value, 0) + ctaWords;
      const budget = spokenWordBudgetForVideo(video, originalText);
      const takeLimits = format === "stories" ? [28, 28] : [24, 40, 26];
      return (Number.isFinite(budget) && totalWords > budget)
        || takeCounts.some((count, index) => count > (takeLimits[index] || takeLimits.at(-1)))
        || ctaWords > 14;
    });
  };

  const hasCTAContradiction = (content = "") => {
    const videos = parseRoteirosFromText(content);
    return videos.some((video) => {
      const decision = String(video.necessidade_cta || "").trim().toLowerCase();
      if (!decision) return false;
      if (decision.startsWith("não") || decision.startsWith("nao")) return Boolean(video.cta);
      if (decision.startsWith("sim")) return !video.cta;
      return false;
    });
  };

  const countGenericProblems = (content = "") => {
    const lower = content.toLowerCase();
    const genericPhrases = [
      "visite nossa loja",
      "não perca essa chance",
      "não perca essa oportunidade",
      "momentos inesquecíveis",
      "qualidade incrível",
      "registre seus melhores momentos",
      "torça com estilo",
      "presente perfeito",
      "venha conferir",
      "aproveite essa promoção",
      "capture cada detalhe",
      "momentos únicos",
      "emocione quem você ama",
      "durar para sempre",
      "cada dia pode ser especial",
      "melhor festa junina da sua vida",
      "smartphone ideal",
      "compartilhe a emoção com quem ama",
      "celebrar com estilo",
      "capture momentos",
      "eterniza sorrisos"
    ];
    const hardScenes = [
      "telão",
      "multidão",
      "pessoas dançando quadrilha",
      "dançando quadrilha",
      "jantar romântico",
      "casais usando",
      "cliente celebrando um gol",
      "fogueiras e balões",
      "grandes festas"
    ];
    const weakCtas = [
      "ação: visitar a loja",
      "cta: visitar a loja",
      "visite nossa loja",
      "venha garantir",
      "garanta seu",
      "escolha seu novo"
    ];

    return {
      generic: genericPhrases.filter((p) => lower.includes(p)).length,
      hardScenes: hardScenes.filter((p) => lower.includes(p)).length,
      weakCtas: weakCtas.filter((p) => lower.includes(p)).length,
      startsAtWrongNumber: /\*\*vídeo\s+[5-9]\b|vídeo\s+[5-9]\b/i.test(content),
    };
  };

  const shouldRewriteResponse = (content = "", originalText = "") => {
    const problems = countGenericProblems(content);
    return problems.startsAtWrongNumber
      || problems.generic >= 1
      || problems.hardScenes >= 1
      || problems.weakCtas >= 1
      || hasInvalidTakeCountForFormat(content, originalText)
      || hasOverlongSpokenCopy(content, originalText)
      || hasCTAContradiction(content);
  };

  const rewriteWeakRoteiros = async (historyForAPI, responseText, originalText) => {
    let improved = responseText;

    for (let attempt = 0; attempt < 1; attempt += 1) {
      if (!shouldRewriteResponse(improved, originalText)) break;

      const rewriteHistory = [
        ...historyForAPI.filter((message) => message.role === "user"),
        {
          role: "user",
          content: `A RESPOSTA ANTERIOR FOI DESCARTADA PELO CHECKLIST. Gere outra do zero, mantendo a solicitação original do usuário: "${originalText}". NÃO tente consertar ou reciclar frases da resposta descartada.

Regras obrigatórias para a reescrita:
1. Comece obrigatoriamente em **Vídeo 1**. Não use Vídeo 5, Vídeo 6, Vídeo 7 ou continuação de histórico.
2. Não use frases genéricas como: "visite nossa loja", "não perca essa chance", "momentos inesquecíveis", "qualidade incrível", "presente perfeito", "torça com estilo", "capture cada detalhe", "momentos únicos", "durar para sempre".
3. Troque cenas difíceis por cenas reais e fáceis: loja, balcão, vitrine, vendedor falando, produto na mão, embalagem, teste de câmera, tela do WhatsApp, cliente simulado e atendimento.
4. Não use cenas como telão, multidão, quadrilha encenada, jantar romântico produzido, cliente celebrando gol ou casal em cena complexa.
5. Classifique o tipo do vídeo e decida se CTA é necessário. Comercial/Ads/oferta/conversão normalmente pede CTA; institucional, cultura, humor, storytelling, awareness e bastidores podem encerrar sem CTA. Se não precisar, use **Necessidade de CTA: Não** e **CTA final: N/A**. Não invente CTA na legenda.
6. Cada vídeo precisa ter abordagem, gancho e ideia central realmente diferentes.
7. Produto principal sempre como protagonista quando o vídeo for de produto. Bônus/oferta apenas como apoio natural em conteúdo comercial.
8. Respeite o formato: Reels/TikTok/Shorts/vídeo curto até 40s = 2–3 takes, máximo 3 e no máximo cerca de 85 palavras faladas no total; Stories/Storytelling curto = 1–2 takes, máximo 2 e falas ainda menores. CTA não conta como take e pode não existir; quando existir, use no máximo uma frase curta.
9. Cada fato deve aparecer uma vez. Não use Take 3 para repetir Take 2 e não use CTA para repetir as regras já explicadas.
10. Escreva como conversa com UMA pessoa: use "você", frases naturais e próximas, sem linguagem de plateia ou publicidade formal. Evite "vocês", "pessoal", "galera" e construções corporativas, salvo quando o contexto realmente exigir.
11. O objetivo concreto do vídeo vem primeiro. Posicionamento é apenas guardrail de coerência: não injete "confiança", "transparência", "premium", "comunidade" ou outros atributos só para parecer estratégico e não invente diferenciais.`
        }
      ];

      improved = await sendMessageToAgent(rewriteHistory);
    }

    return improved;
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || loading) return;
    if (!conversaId) {
      setError("Inicie um novo chat antes de enviar a mensagem.");
      return;
    }
    if (!configured) {
      setError(healthError ? "Não foi possível consultar a configuração." : "A chave OpenAI não está configurada.");
      return;
    }

    setError("");
    setInput("");

    const newMessages = [...messages, { role: "user", content: text }];
    setMessages(newMessages);
    const userOrder = msgOrder + 1;
    setMsgOrder(userOrder);
    setLoading(true);

    try {
      // Persistência confirmada: não inicia a geração antes de garantir que o pedido
      // já está salvo. Isso evita perder histórico em F5/saída durante a chamada da IA.
      if (conversaId) {
        await saveMessage(conversaId, "user", text, userOrder);
        const updated = await updateConversa(conversaId, text, { titulo: makeConversationTitle(text, "Novo roteiro") });
        setConversa((current) => ({ ...current, ...updated }));
        onConversaChange?.(conversaId, updated);
      }
      const apiBase = newMessages.filter((m, i) => !(i === 0 && m === WELCOME_MESSAGE));
      const contextPrefix = getContextMessage();
      const isNewGeneration = hasStrongNewGenerationIntent(text);

      // Para nova leva de roteiros, não envia histórico antigo. Isso evita contaminação e Vídeo 5/6/7/8.
      const historyForAPI = isNewGeneration
        ? [{ role: "user", content: buildCleanGenerationMessage(text) }]
        : isRejectedRevisionRequest(text)
          ? buildRejectedRevisionHistory(apiBase)
          : apiBase.map((m, i) => {
              if (m.role === "user" && i === 0 && contextPrefix) {
                return { role: "user", content: `${contextPrefix}\n\n${m.content}` };
              }
              return { role: m.role, content: m.content };
            });

      let responseText = normalizeAIContent(await sendMessageToAgent(historyForAPI));
      responseText = await rewriteWeakRoteiros(historyForAPI, responseText, text);
      const parsed = parseAgentResponse(responseText);

      if (parsed.type === "roteiros") {
        const data = parsed.data;
        setRoteiros(data.ideias);
        setBriefing(data.resumo_briefing || "");

        if (pecaId) {
          saveRoteiros(pecaId, data);
          try {
            unwrapCommandResult(await salvarRoteirosGeradosPeca(pecaId, data, conversaId));
          } catch (e) {
            console.error("Erro ao salvar roteiros no backend", safeErrorLog(e, "Persistencia de roteiros indisponivel."));
          }
          onRoteirosSalvos?.(data);
        }

        const assistantContent = normalizeAIContent(responseText);
        const aiOrder = userOrder + 1;
        setMsgOrder(aiOrder);
        setMessages((prev) => [...prev, { role: "assistant", content: assistantContent }]);
        if (conversaId) {
          await saveMessage(conversaId, "assistant", assistantContent, aiOrder);
          const updated = await updateConversa(conversaId, assistantContent, {
            possui_roteiros: true,
            quantidade_roteiros: data.ideias?.length || 0,
          });
          setConversa((current) => ({ ...current, ...updated }));
          onConversaChange?.(conversaId, updated);
        }
      } else {
        const aiOrder = userOrder + 1;
        setMsgOrder(aiOrder);
        setMessages((prev) => [...prev, { role: "assistant", content: responseText }]);
        if (conversaId) {
          const isRoteiro = responseText.includes("**Vídeo") || responseText.includes("**Take");
          await saveMessage(conversaId, "assistant", responseText, aiOrder);
          const updated = await updateConversa(conversaId, responseText, isRoteiro ? { possui_roteiros: true } : {});
          setConversa((current) => ({ ...current, ...updated }));
          onConversaChange?.(conversaId, updated);
        }
      }
    } catch (err) {
      setError(err.message || "Erro ao conectar com a OpenAI.");
    } finally {
      setLoading(false);
    }
  };

  // Regenerar uma ideia específica sem resetar o chat
  const handleRegenerateIdea = async (index) => {
    if (!configured || loading) return;
    setError("");
    setLoading(true);
    try {
      // Construir nova mensagem do usuário para regenerar a ideia
      const regeneratePrompt = `Por favor, gere uma nova ideia substituindo a ideia ${index + 1}. Apenas atualize essa ideia e mantenha as demais. Responda com um JSON contendo apenas uma entrada no array 'ideias'.`;
      // Adiciona a mensagem de regeneração ao histórico
      const newMessages = [...messages, { role: "user", content: regeneratePrompt }];
      // Prepara histórico para API, injetando contexto na primeira mensagem do usuário
      const historyForAPI = newMessages
        .filter((m, i) => !(i === 0 && m === WELCOME_MESSAGE))
        .map((m, i) => {
          if (m.role === "user" && i === 0 && getContextMessage()) {
            const contextPrefix = getContextMessage();
            return { role: "user", content: `${contextPrefix}\n\n${m.content}` };
          }
          return { role: m.role, content: m.content };
        });
      const responseText = await sendMessageToAgent(historyForAPI);
      const parsed = parseAgentResponse(responseText);
      if (parsed.type === "roteiros") {
        // Substitui apenas a ideia regenerada
        const newIdea = parsed.data.ideias?.[0];
        setRoteiros((prev) => {
          const updated = Array.from(prev);
          if (newIdea) {
            updated[index] = newIdea;
          }
          return updated;
        });
        // Atualiza briefing se enviado
        if (parsed.data.resumo_briefing) setBriefing(parsed.data.resumo_briefing);
        // Salva atualização local e no backend
        if (pecaId) {
          const updatedData = {
            resumo_briefing: parsed.data.resumo_briefing || briefing,
            ideias: (() => {
              const ideas = Array.from(roteiros || []);
              if (newIdea) {
                ideas[index] = newIdea;
              }
              return ideas;
            })(),
          };
          saveRoteiros(pecaId, updatedData);
          try {
            unwrapCommandResult(await salvarRoteirosGeradosPeca(pecaId, updatedData, conversaId));
          } catch (e) {
            console.error("Erro ao atualizar roteiros no backend", safeErrorLog(e, "Atualizacao de roteiros indisponivel."));
          }
        }
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `♻️ Ideia ${index + 1} regenerada com sucesso!` },
        ]);
      } else {
        // caso retorne texto normal
        setMessages((prev) => [...prev, { role: "assistant", content: responseText }]);
      }
    } catch (err) {
      setError(err.message || "Erro ao regenerar a ideia.");
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleClear = async () => {
    if (messages.length <= 1) return;
    if (!window.confirm("Iniciar nova conversa? A atual fica salva no histórico.")) return;
    try {
      const next = await archiveAndNew(conversaId, { clienteId: conversa?.cliente_id || clienteId, cicloId: conversa?.ciclo_mensal_id || cicloId, pecaId: conversa?.peca_conteudo_id || pecaId });
      setConversaId(next.id);
      setConversa(next);
      setMessages([WELCOME_MESSAGE]);
      setMsgOrder(0);
      setRoteiros(null);
      setBriefing("");
      onConversaChange?.(next.id);
    } catch (clearError) {
      setError(clearError.message || "Não foi possível iniciar uma nova conversa.");
      return;
    }
    if (pecaId) clearRoteiros(pecaId);
  };

  const handleDownloadConversation = () => {
    const exportable = messages.filter((m) => m !== WELCOME_MESSAGE);
    if (exportable.length <= 0) return;
    downloadConversationText(exportable, "roteiro-ia");
  };

  // A última versão em texto é a fonte editável e também alimenta os PDFs revisados.
  const roteiroTextMessages = messages.filter((m) => {
    if (m.role !== "assistant") return false;
    const content = normalizeAIContent(m.content);
    const hasVideo = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:V[ÍI]DEO|Vídeo|Video)\s*\d+/i.test(content);
    const hasTake = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?Take\s*1\s*:?/i.test(content);
    return hasVideo && hasTake;
  });
  const hasTextRoteiros = roteiroTextMessages.length > 0;
  const lastRoteiroText = roteiroTextMessages.at(-1)?.content || "";

  const openRoteiroEditor = () => {
    setRoteiroDraft(normalizeAIContent(lastRoteiroText));
    setRoteiroEditorError("");
    setRoteiroEditorOpen(true);
  };

  const handleSaveRoteiroRevision = async () => {
    const revised = String(roteiroDraft || "").trim();
    if (!revised) {
      setRoteiroEditorError("O roteiro não pode ficar vazio.");
      return;
    }
    const parsed = parseRoteirosFromText(revised);
    if (!parsed.length || parsed.some((video) => !Array.isArray(video.takes) || video.takes.length === 0)) {
      setRoteiroEditorError("Mantenha pelo menos um bloco de Vídeo com Take 1. Você pode editar falas, cenas, gancho, legenda e CTA livremente.");
      return;
    }
    if (!conversaId) {
      setRoteiroEditorError("Não foi possível identificar a conversa para salvar esta revisão.");
      return;
    }

    setSavingRevision(true);
    setRoteiroEditorError("");
    try {
      const aiOrder = msgOrder + 1;
      await saveMessage(conversaId, "assistant", revised, aiOrder);
      const updated = await updateConversa(conversaId, revised, {
        possui_roteiros: true,
        quantidade_roteiros: parsed.length,
      });
      setMsgOrder(aiOrder);
      setMessages((prev) => [...prev, { role: "assistant", content: revised }]);
      setConversa((current) => ({ ...current, ...updated }));
      onConversaChange?.(conversaId, updated);
      onRoteirosSalvos?.();
      setRoteiroEditorOpen(false);
    } catch (revisionError) {
      setRoteiroEditorError(revisionError?.message || "Não foi possível salvar a versão revisada.");
    } finally {
      setSavingRevision(false);
    }
  };

  const hasApiKey = configured === true;
  const conversationClientId = conversa?.cliente_id || "";
  const conversationCycleId = conversa?.ciclo_mensal_id || "";
  const conversationPieceId = conversa?.peca_conteudo_id || "";
  const resolvedCycleName = cicloNome || ciclos.find((cycle) => cycle.id === conversationCycleId)?.nome_ciclo || ciclos.find((cycle) => cycle.id === conversationCycleId)?.mes_referencia || "";
  const pdfPreviewOptions = {
    clientName: clienteNome || clientes.find((client) => client.id === conversationClientId)?.nome || clientes.find((client) => client.id === conversationClientId)?.nome_fantasia || "",
    branding: companyBranding,
    cycleName: resolvedCycleName,
    driveSave: conversaId ? {
      clienteId: conversationClientId,
      cycleId: conversationCycleId,
      pieceId: conversationPieceId,
      clients: clientes,
      cycles: ciclos,
      pieces: pecas,
      existingUrl: conversa?.drive_pdf_url || "",
      onEnsure: ({ clienteId: selectedClientId, cycleId: selectedCycleId }) => {
        const selectedCycle = ciclos.find((cycle) => cycle.id === selectedCycleId);
        return ensureDriveStructure.mutateAsync({
          clienteId: selectedClientId,
          cicloId: selectedCycleId,
          mesReferencia: selectedCycle?.mes_referencia,
        });
      },
      onSave: async (blob, selectedContext) => {
        const selectedClientId = selectedContext?.clienteId || "";
        const selectedCycleId = selectedContext?.cycleId || "";
        const selectedPieceId = selectedContext?.pieceId || conversationPieceId || pecaId || "";
        if (!selectedClientId || !selectedCycleId) {
          throw new Error("Selecione cliente e ciclo para salvar no Drive.");
        }
        const associated = await associateConversaContext(conversaId, {
          clienteId: selectedClientId,
          cicloId: selectedCycleId,
          pecaId: selectedPieceId,
        });
        const current = { ...conversa, ...associated };
        setConversa(current);
        onConversaChange?.(current.id, current);
        const result = await driveService.saveRoteiroPdf({
          blob,
          clienteId: selectedClientId,
          cicloId: selectedCycleId,
          conversaId,
          pecaId: selectedPieceId || undefined,
          fileName: selectedContext?.fileName || undefined,
          fileRole: selectedContext?.fileRole || undefined,
        });
        setConversa((value) => ({
          ...value,
          drive_pdf_file_id: result.fileId,
          drive_pdf_url: result.webViewLink,
          drive_pdf_saved_at: result.savedAt,
        }));
        return result;
      },
    } : undefined,
  };

  return (
    <div className="flex h-full w-full min-h-0 min-w-0 flex-1 flex-col gap-4">
      {/* Header */}
      {showHeader && (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <AIAssistantAvatar />
            <div>
              <h2 className="font-black text-foreground">Assistente de Roteiros IA</h2>
              <p className="text-xs text-muted-foreground">
                {[clienteNome, cicloNome, pecaNome].filter(Boolean).join(" · ") || "Conversa avulsa"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* PDF export — formato texto (novo) */}
            {hasTextRoteiros && (
              <>
                <button type="button" onClick={openRoteiroEditor}
                  className="flex items-center gap-1.5 rounded-xl border border-next-cyan/30 bg-next-cyan/10 px-3 py-2 text-xs font-semibold text-next-cyan hover:bg-next-cyan/15">
                  <Pencil className="h-3.5 w-3.5" /> Editar roteiro
                </button>
                <button type="button"
                  onClick={() => exportPDFCliente(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
                  className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground hover:opacity-80">
                  <Printer className="h-3.5 w-3.5" /> PDF Cliente
                </button>
                <button type="button"
                  onClick={() => exportPDFVideomaker(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
                  className="flex items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white hover:bg-next-pink/90">
                  <Printer className="h-3.5 w-3.5" /> PDF Produção
                </button>
              </>
            )}
            {/* PDF export — formato JSON estruturado (contexto de Peça) */}
            {roteiros && !hasTextRoteiros && (
              <>
                <button type="button" onClick={() => printRoteiroCliente(roteiros, briefing, pdfPreviewOptions)}
                  className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground hover:opacity-80">
                  <Printer className="h-3.5 w-3.5" /> PDF Cliente
                </button>
                <button type="button" onClick={() => printRoteiroVideomaker(roteiros, briefing, pdfPreviewOptions)}
                  className="flex items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white hover:bg-next-pink/90">
                  <Printer className="h-3.5 w-3.5" /> PDF Produção
                </button>
              </>
            )}
            {messages.length > 1 && (
              <button type="button" onClick={handleDownloadConversation}
                className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground hover:opacity-80"
                title="Baixar histórico da conversa">
                <Download className="h-3.5 w-3.5" /> Histórico
              </button>
            )}
            {messages.length > 1 && (
              <button type="button" onClick={handleClear}
                className="rounded-xl border border-border bg-secondary p-2 text-xs text-muted-foreground hover:text-foreground"
                title="Nova conversa">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}


      {configured === null && (
        <div className="rounded-xl border border-border bg-secondary/50 px-4 py-3 text-xs text-muted-foreground">
          Verificando configuração da API...
        </div>
      )}
      {configured === false && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-400">
          ⚠️ {healthError ? "Não foi possível consultar a configuração." : "A chave OpenAI não está configurada."}
        </div>
      )}

      {!showHeader && conversationHasClient ? (
        <div className="px-1 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">{clienteNome || "Cliente vinculado"}</span>
          {cicloNome ? ` · ${cicloNome}` : ""}
        </div>
      ) : null}

      {!showHeader && !loadingHistory && conversaId && !conversationHasClient && (
        <div className="px-1 text-xs text-muted-foreground">
          Conversa avulsa · vincule cliente e ciclo apenas ao salvar no Drive.
        </div>
      )}

      {!showHeader && hasTextRoteiros && (
        <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-card px-3 py-2">
          <span className="mr-auto text-xs text-muted-foreground">Versão atual do roteiro</span>
          <button type="button" onClick={openRoteiroEditor}
            className="flex items-center gap-1.5 rounded-lg border border-next-cyan/30 bg-next-cyan/10 px-2.5 py-1.5 text-xs font-semibold text-next-cyan">
            <Pencil className="h-3.5 w-3.5" /> Editar
          </button>
          <button type="button" onClick={() => exportPDFCliente(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 py-1.5 text-xs font-semibold text-foreground">
            <Printer className="h-3.5 w-3.5" /> PDF Cliente
          </button>
          <button type="button" onClick={() => exportPDFVideomaker(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
            className="flex items-center gap-1.5 rounded-lg bg-next-pink px-2.5 py-1.5 text-xs font-semibold text-white">
            <Printer className="h-3.5 w-3.5" /> PDF Produção
          </button>
        </div>
      )}

      {/* Chat box */}
      <div className="os-ai-chat flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl border border-border bg-card overflow-hidden">
        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4 min-h-[360px] lg:min-h-0">
          {loadingHistory && (
            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico...
            </div>
          )}
          {messages.map((msg, i) => (
            <MessageBubble
              key={i}
              msg={msg}
              onCopy={handleCopy}
              copiedId={copiedId}
              msgId={i}
              clienteNome={clienteNome}
              canal={canal}
              pdfPreviewOptions={pdfPreviewOptions}
            />
          ))}
          {loading && <TypingIndicator />}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="os-ai-composer border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {error && (
            <p className="mb-2 text-xs text-red-400 px-1">{error}</p>
          )}
          <div className="flex gap-2">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={!conversaId ? "Inicie um novo chat" : hasApiKey ? "Descreva o vídeo que quer criar... (Enter para enviar)" : "Configure a API Key primeiro"}
              disabled={!hasApiKey || !conversaId || loading}
              rows={2}
              className="flex-1 resize-none rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-next-pink/30 disabled:opacity-50"
            />
            <AudioTranscriptionButton disabled={!hasApiKey || !conversaId || loading} onTranscribed={(text) => setInput((current) => current ? `${current} ${text}` : text)} />
            <button
              type="button"
              onClick={handleSend}
              disabled={!input.trim() || !hasApiKey || !conversaId || loading}
              className="flex-shrink-0 flex items-center justify-center rounded-xl bg-next-pink p-3 text-white hover:bg-next-pink/90 disabled:opacity-40"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {roteiroEditorOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6" onClick={() => !savingRevision && setRoteiroEditorOpen(false)}>
          <div className="flex max-h-[calc(100dvh-2rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-3 sm:px-5">
              <div>
                <h3 className="font-black text-foreground">Editar versão do roteiro</h3>
                <p className="mt-1 text-xs text-muted-foreground">Edite falas, takes, cenas, gancho, legenda ou CTA. Ao salvar, a versão original permanece no histórico e a revisão passa a alimentar os PDFs.</p>
              </div>
              <button type="button" disabled={savingRevision} onClick={() => setRoteiroEditorOpen(false)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40" aria-label="Fechar editor">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              <textarea
                value={roteiroDraft}
                onChange={(event) => setRoteiroDraft(event.target.value)}
                className="min-h-[55dvh] w-full resize-y rounded-xl border border-border bg-background p-4 font-mono text-[12px] leading-5 text-foreground focus:border-next-cyan/50 focus:outline-none"
                spellCheck="true"
                aria-label="Conteúdo editável do roteiro"
              />
              {roteiroEditorError ? <p className="mt-2 text-xs text-red-400">{roteiroEditorError}</p> : null}
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Mantenha os títulos “Vídeo” e pelo menos “Take 1” para o PDF reconhecer a estrutura. CTA final: N/A é válido quando o conteúdo não precisa de chamada para ação.</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
              <button type="button" disabled={savingRevision} onClick={() => setRoteiroEditorOpen(false)} className="rounded-xl border border-border bg-secondary px-4 py-2 text-sm text-foreground disabled:opacity-40">Cancelar</button>
              <button type="button" disabled={savingRevision || !roteiroDraft.trim()} onClick={() => void handleSaveRoteiroRevision()} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
                {savingRevision ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {savingRevision ? "Salvando..." : "Salvar versão revisada"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Roteiros gerados */}
      {roteiros && roteiros.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-border" />
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              {roteiros.length} ideias geradas
            </p>
            <div className="h-px flex-1 bg-border" />
          </div>
          {briefing && (
            <div className="rounded-xl border border-border bg-secondary/50 px-4 py-3">
              <p className="text-xs font-semibold text-muted-foreground mb-1">📋 Briefing</p>
              <p className="text-xs text-foreground">{briefing}</p>
            </div>
          )}
          {roteiros.map((ideia, i) => (
            <IdeiaCard
              key={ideia.id || i}
              ideia={ideia}
              index={i}
              onRegenerate={() => handleRegenerateIdea(i)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
