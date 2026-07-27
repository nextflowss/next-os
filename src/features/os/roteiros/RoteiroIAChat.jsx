// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Bot, Copy, Download, Send, Loader2, Trash2, Printer, User, Sparkles } from "lucide-react";
import { sendMessageToAgent, parseAgentResponse, getSavedRoteiros, saveRoteiros, clearRoteiros } from "./roteiroAgent";
import { exportPDFCliente, exportPDFVideomaker } from "./exportRoteirosPDF";
import { getNextosAIHealth } from "@/services/ai/nextosAIClient";
import { salvarRoteirosGeradosPeca } from "@/commands/producao/peca.commands";
import { IdeiaCard, printRoteiroCliente, printRoteiroVideomaker } from "./RoteiroCard";
import { associateConversaContext, downloadConversationText, getConversaById, getOrCreateConversa, loadMessages, makeConversationTitle, saveMessage, updateConversa, archiveAndNew } from "./conversaIAService";
import MessageActions from "./MessageActions";
import { unwrapCommandResult } from "@/services/core/command-result";
import { AudioTranscriptionButton } from "@/components/os/AudioTranscriptionButton";
import { AIMessageContent } from "@/components/os/AIMessageContent";
import { normalizeAIContent } from "@/services/ai/aiResponse";
import { useCiclosMensais, useEnsureDriveStructureMutation } from "@/hooks/next-os/useNextOS";
import { driveService } from "@/services/drive/drive.service";

const WELCOME_MESSAGE = {
  role: "assistant",
  content: "Oi! 👋 Sou seu assistente de roteiros do **Next OS**.\n\nMe conta sobre o vídeo que você quer criar. Pode começar com:\n• O nicho ou segmento do cliente\n• O produto principal\n• O canal (Reels, TikTok, Stories, Shorts...)\n• Quantos vídeos você quer gerar\n\nVou fazer perguntas só se precisar de mais alguma info!",
};

function MessageBubble({ msg, onCopy, copiedId, msgId, clienteNome, canal }) {
  const isUser = msg.role === "user";

  return (
    <div className={`flex gap-2 items-end ${isUser ? "flex-row-reverse" : ""}`}>
      <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${isUser ? "bg-next-pink" : "bg-secondary border border-border"}`}>
        {isUser
          ? <User className="h-4 w-4 text-white" />
          : <Bot className="h-4 w-4 text-next-pink" />}
      </div>
      <div className="flex flex-col gap-1" style={{ maxWidth: "92%" }}>
        <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? "rounded-tr-sm bg-next-pink text-white"
            : "rounded-tl-sm bg-secondary text-foreground"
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
      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-secondary border border-border">
        <Bot className="h-4 w-4 text-next-pink" />
      </div>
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
  const [associating, setAssociating] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const [msgOrder, setMsgOrder] = useState(0);
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [roteiros, setRoteiros] = useState(null);
  const [briefing, setBriefing] = useState("");
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const ciclos = useCiclosMensais().data || [];
  const ensureDriveStructure = useEnsureDriveStructureMutation();

  const handleCopy = (content, id, shouldNormalize = true) => {
    const copyContent = shouldNormalize ? normalizeAIContent(content) : String(content ?? "");
    navigator.clipboard.writeText(copyContent)
      .then(() => { setCopiedId(id); setTimeout(() => setCopiedId(null), 1800); })
      .catch(() => { setCopiedId("error_" + id); setTimeout(() => setCopiedId(null), 1800); });
  };
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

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
        if (activeConversaId) {
          // Conversa específica selecionada no sidebar
          setConversaId(activeConversaId);
          const current = await getConversaById(activeConversaId);
          setConversa(current);
          const msgs = await loadMessages(activeConversaId);
          if (msgs.length > 0) {
            setMessages(msgs.map((m) => ({ role: m.role, content: m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo })));
            setMsgOrder(msgs.length);
          }
        } else if (clienteId) {
          // Busca ou cria conversa ativa
          const current = await getOrCreateConversa({ clienteId, cicloId, pecaId });
          setConversaId(current.id);
          setConversa(current);
          const msgs = await loadMessages(current.id);
          if (msgs.length > 0) {
            setMessages(msgs.map((m) => ({ role: m.role, content: m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo })));
            setMsgOrder(msgs.length);
          }
          onConversaChange?.(current.id);
        }
      } catch (e) {
        console.error("Erro ao inicializar conversa", e);
      } finally {
        setLoadingHistory(false);
      }
    }
    initConversa();
  }, []);

  const conversationHasClient = Boolean(conversa?.cliente_id);
  const canAssociateKnownContext = Boolean(conversaId && !conversationHasClient && clienteId);

  const handleAssociateContext = async () => {
    if (!canAssociateKnownContext || associating) return;
    setAssociating(true);
    setError("");
    try {
      const updated = await associateConversaContext(conversaId, { clienteId, cicloId, pecaId });
      setConversa(updated);
      onConversaChange?.(updated.id);
    } catch (associationError) {
      setError(associationError.message || "Não foi possível associar a conversa.");
    } finally {
      setAssociating(false);
    }
  };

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
    const parts = [`Estou gerando roteiros para a peça: "${pecaNome}"`];
    if (clienteNome) parts.push(`Cliente: ${clienteNome}`);
    if (cicloNome) parts.push(`Ciclo: ${cicloNome}`);
    if (canal) parts.push(`Canal: ${canal}`);
    if (tipoPeca) parts.push(`Tipo de peça: ${tipoPeca}`);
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
    return `${base}\n\nINSTRUÇÃO TÉCNICA DO SISTEMA:\nEsta é uma NOVA GERAÇÃO DO ZERO. Ignore qualquer roteiro, numeração, ideia ou resposta anterior desta conversa. Comece obrigatoriamente em **Vídeo 1** e siga em ordem: **Vídeo 1**, **Vídeo 2**, **Vídeo 3**... Nunca continue como Vídeo 5, Vídeo 6 etc., salvo se o usuário pedir explicitamente continuação. Aplique rigorosamente o checklist anti-genérico, use cenas graváveis em loja/ambiente real e CTAs comerciais fortes para a ação desejada.`;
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

  const shouldRewriteResponse = (content = "") => {
    const problems = countGenericProblems(content);
    return problems.startsAtWrongNumber || problems.generic >= 1 || problems.hardScenes >= 1 || problems.weakCtas >= 1;
  };

  const rewriteWeakRoteiros = async (historyForAPI, responseText, originalText) => {
    let improved = responseText;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (!shouldRewriteResponse(improved)) break;

      const rewriteHistory = [
        ...historyForAPI,
        { role: "assistant", content: improved },
        {
          role: "user",
          content: `REPROVADO NO CHECKLIST DE QUALIDADE. Reescreva completamente a resposta anterior, mantendo a solicitação original do usuário: "${originalText}".

Regras obrigatórias para a reescrita:
1. Comece obrigatoriamente em **Vídeo 1**. Não use Vídeo 5, Vídeo 6, Vídeo 7 ou continuação de histórico.
2. Não use frases genéricas como: "visite nossa loja", "não perca essa chance", "momentos inesquecíveis", "qualidade incrível", "presente perfeito", "torça com estilo", "capture cada detalhe", "momentos únicos", "durar para sempre".
3. Troque cenas difíceis por cenas reais e fáceis: loja, balcão, vitrine, vendedor falando, produto na mão, embalagem, teste de câmera, tela do WhatsApp, cliente simulado e atendimento.
4. Não use cenas como telão, multidão, quadrilha encenada, jantar romântico produzido, cliente celebrando gol ou casal em cena complexa.
5. O CTA deve ser direto e comercial, preferencialmente WhatsApp quando fizer sentido. Exemplo: "Chama no WhatsApp e veja os modelos disponíveis hoje".
6. Cada vídeo precisa ter abordagem, gancho e ideia central realmente diferentes.
7. Produto principal sempre como protagonista. Bônus/oferta apenas como apoio natural.
8. Mantenha o formato completo com Take 1, Take 2, Take 3 quando necessário e CTA final.`
        }
      ];

      improved = await sendMessageToAgent(rewriteHistory);
    }

    return improved;
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || loading) return;
    if (!conversaId || !conversationHasClient) {
      setError("Associe esta conversa a um cliente antes de gerar um roteiro.");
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

    // Persiste mensagem do usuário (não bloqueia o fluxo principal)
    if (conversaId) {
      saveMessage(conversaId, "user", text, userOrder).catch(() => {});
      updateConversa(conversaId, text, { titulo: makeConversationTitle(text, "Novo roteiro") }).catch(() => {});
      onConversaChange?.(conversaId);
    }

    try {
      const apiBase = newMessages.filter((m, i) => !(i === 0 && m === WELCOME_MESSAGE));
      const contextPrefix = getContextMessage();
      const isNewGeneration = hasStrongNewGenerationIntent(text);

      // Para nova leva de roteiros, não envia histórico antigo. Isso evita contaminação e Vídeo 5/6/7/8.
      const historyForAPI = isNewGeneration
        ? [{ role: "user", content: buildCleanGenerationMessage(text) }]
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
            console.error("Erro ao salvar roteiros no backend", e);
          }
          onRoteirosSalvos?.(data);
        }

        const assistantContent = `✅ Perfeito! Gerei **${data.ideias?.length || 4} ideias de roteiro** com base no seu briefing.\n\nRole para baixo para ver os roteiros completos. Você pode imprimir a **versão cliente** (resumida) ou a **versão videomaker** (completa com takes e detalhes técnicos).`;
        const aiOrder = userOrder + 1;
        setMsgOrder(aiOrder);
        setMessages((prev) => [...prev, { role: "assistant", content: assistantContent }]);
        if (conversaId) {
          saveMessage(conversaId, "assistant", assistantContent, aiOrder).catch(() => {});
          updateConversa(conversaId, assistantContent, { possui_roteiros: true }).catch(() => {});
          onConversaChange?.(conversaId);
        }
      } else {
        const aiOrder = userOrder + 1;
        setMsgOrder(aiOrder);
        setMessages((prev) => [...prev, { role: "assistant", content: responseText }]);
        if (conversaId) {
          const isRoteiro = responseText.includes("**Vídeo") || responseText.includes("**Take");
          saveMessage(conversaId, "assistant", responseText, aiOrder).catch(() => {});
          updateConversa(conversaId, responseText, isRoteiro ? { possui_roteiros: true } : {}).catch(() => {});
          onConversaChange?.(conversaId);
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
            console.error("Erro ao atualizar roteiros no backend", e);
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

  // Detecta se há roteiros em formato texto nas mensagens
  const hasTextRoteiros = messages.some(
    (m) => m.role === "assistant" && (normalizeAIContent(m.content).includes("**Vídeo") || normalizeAIContent(m.content).includes("**Take 1"))
  );
  const lastRoteiroText = [...messages].reverse().find(
    (m) => m.role === "assistant" && (normalizeAIContent(m.content).includes("**Vídeo") || normalizeAIContent(m.content).includes("**Take 1"))
  )?.content || "";

  const hasApiKey = configured === true;
  const conversationClientId = conversa?.cliente_id || "";
  const conversationCycleId = conversa?.ciclo_mensal_id || "";
  const driveCycles = ciclos.filter((cycle) => (
    cycle.cliente_id === conversationClientId
    && (!conversationCycleId || cycle.id === conversationCycleId)
  ));
  const pdfPreviewOptions = {
    driveSave: conversationClientId ? {
      clienteId: conversationClientId,
      cycleId: conversationCycleId,
      cycles: driveCycles,
      existingUrl: conversa?.drive_pdf_url || "",
      onEnsure: (selectedCycleId) => {
        const selectedCycle = driveCycles.find((cycle) => cycle.id === selectedCycleId);
        return ensureDriveStructure.mutateAsync({
          clienteId: conversationClientId,
          cicloId: selectedCycleId,
          mesReferencia: selectedCycle?.mes_referencia,
        });
      },
      onSave: async (blob, selectedCycleId) => {
        let current = conversa;
        if (!current?.ciclo_mensal_id) {
          current = await associateConversaContext(conversaId, {
            clienteId: conversationClientId,
            cicloId: selectedCycleId,
            pecaId: current?.peca_conteudo_id || pecaId,
          });
          setConversa(current);
        }
        if (current.ciclo_mensal_id !== selectedCycleId) {
          throw new Error("A conversa já está vinculada a outro ciclo.");
        }
        const result = await driveService.saveRoteiroPdf({
          blob,
          clienteId: conversationClientId,
          cicloId: selectedCycleId,
          conversaId,
          pecaId: current?.peca_conteudo_id || pecaId || undefined,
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
    <div className="flex h-full min-h-0 flex-col gap-4">
      {/* Header */}
      {showHeader && (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-next-pink" />
            <div>
              <h2 className="font-black text-foreground">Assistente de Roteiros IA</h2>
              <p className="text-xs text-muted-foreground">
                {[clienteNome, cicloNome, pecaNome].filter(Boolean).join(" · ") || "Selecione o contexto da conversa"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* PDF export — formato texto (novo) */}
            {hasTextRoteiros && (
              <>
                <button type="button"
                  onClick={() => exportPDFCliente(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
                  className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground hover:opacity-80">
                  <Printer className="h-3.5 w-3.5" /> PDF Cliente
                </button>
                <button type="button"
                  onClick={() => exportPDFVideomaker(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
                  className="flex items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white hover:bg-next-pink/90">
                  <Printer className="h-3.5 w-3.5" /> PDF Videomaker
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
                  <Printer className="h-3.5 w-3.5" /> PDF Videomaker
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
        <div className="rounded-xl border border-border bg-secondary/50 px-4 py-2 text-xs text-muted-foreground">
          Contexto: <span className="font-semibold text-foreground">{clienteNome || "Cliente vinculado"}</span>
          {cicloNome ? ` · ${cicloNome}` : " · sem ciclo selecionado"}
        </div>
      ) : null}

      {!loadingHistory && !conversationHasClient && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-300">
          <p className="font-semibold">Esta conversa ainda não está associada a um cliente.</p>
          <p className="mt-1 text-amber-200/80">A associação é obrigatória antes de gerar um novo roteiro.</p>
          {canAssociateKnownContext ? (
            <button
              type="button"
              onClick={() => void handleAssociateContext()}
              disabled={associating}
              className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 font-semibold text-amber-200 disabled:opacity-50"
            >
              {associating ? "Associando..." : `Associar a ${clienteNome || "este cliente"}`}
            </button>
          ) : null}
        </div>
      )}
      {configured === true && (
        <div className="rounded-xl border border-green-500/20 bg-green-500/5 px-4 py-3 text-xs text-green-400">
          Chave OpenAI configurada. Este status não confirma saldo ou cota da API.
        </div>
      )}

      {/* Chat box */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl border border-border bg-card overflow-hidden">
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
            />
          ))}
          {loading && <TypingIndicator />}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {error && (
            <p className="mb-2 text-xs text-red-400 px-1">{error}</p>
          )}
          <div className="flex gap-2">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={!conversationHasClient ? "Selecione ou associe um cliente primeiro" : hasApiKey ? "Descreva o vídeo que quer criar... (Enter para enviar)" : "Configure a API Key primeiro"}
              disabled={!hasApiKey || !conversationHasClient || loading}
              rows={2}
              className="flex-1 resize-none rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-next-pink/30 disabled:opacity-50"
            />
            <AudioTranscriptionButton disabled={!hasApiKey || !conversationHasClient || loading} onTranscribed={(text) => setInput((current) => current ? `${current} ${text}` : text)} />
            <button
              type="button"
              onClick={handleSend}
              disabled={!input.trim() || !hasApiKey || !conversationHasClient || loading}
              className="flex-shrink-0 flex items-center justify-center rounded-xl bg-next-pink p-3 text-white hover:bg-next-pink/90 disabled:opacity-40"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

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
