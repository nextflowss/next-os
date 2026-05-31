// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Bot, Send, Loader2, Trash2, Printer, User, Sparkles, Copy } from "lucide-react";
import { sendMessageToAgent, parseAgentResponse, getSavedRoteiros, saveRoteiros, clearRoteiros } from "./roteiroAgent";
import { exportPDFCliente, exportPDFVideomaker } from "./exportRoteirosPDF";
import { base44 } from "@/api/base44Client";
import { IdeiaCard, printRoteiroCliente, printRoteiroVideomaker } from "./RoteiroCard";
import { getOrCreateConversa, loadMessages, saveMessage, updateConversa, archiveAndNew, listConversas } from "./conversaIAService";
import MessageActions, { isRoteiroContent } from "./MessageActions";

const WELCOME_MESSAGE = {
  role: "assistant",
  content: "Oi! 👋 Sou seu assistente de roteiros do **Next OS**.\n\nMe conta sobre o vídeo que você quer criar. Pode começar com:\n• O nicho ou segmento do cliente\n• O produto principal\n• O canal (Reels, TikTok, Stories, Shorts...)\n• Quantos vídeos você quer gerar\n\nVou fazer perguntas só se precisar de mais alguma info!",
};

function MessageBubble({ msg, onCopy, copiedId, msgId }) {
  const isUser = msg.role === "user";

  const formatted = msg.content
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br/>");

  return (
    <div className={`flex gap-2 items-end ${isUser ? "flex-row-reverse" : ""}`}>
      <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${isUser ? "bg-next-pink" : "bg-secondary border border-border"}`}>
        {isUser
          ? <User className="h-4 w-4 text-white" />
          : <Bot className="h-4 w-4 text-next-pink" />}
      </div>
      <div className="flex flex-col gap-1" style={{ maxWidth: "80%" }}>
        <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? "rounded-tr-sm bg-next-pink text-white"
            : "rounded-tl-sm bg-secondary text-foreground"
        }`}>
          <span dangerouslySetInnerHTML={{ __html: formatted }} />
        </div>
        {isUser && onCopy && (
          <button
            type="button"
            onClick={() => onCopy(msg.content, msgId)}
            className="flex items-center gap-1 self-end rounded-lg border border-next-pink/30 bg-next-pink/10 px-2 py-1 text-[10px] text-next-pink hover:bg-next-pink/20 transition-colors font-semibold"
            title="Copiar mensagem"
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

export function RoteiroIAChat({ pecaId, pecaNome, clienteNome, cicloNome, canal, tipoPeca, produto, onRoteirosSalvos, showHeader = true, activeConversaId = null, onConversaChange }) {
  // Carrega a chave da API do backend. Por motivos de segurança, a chave
  // não é visível no painel de configuração, mas é recuperada aqui para
  // enviar requisições à OpenAI.
  // null = verificando, true = configurado, false = não configurado
  const [configured, setConfigured] = useState(null);
  const [conversaId, setConversaId] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const [msgOrder, setMsgOrder] = useState(0);
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [roteiros, setRoteiros] = useState(null);
  const [briefing, setBriefing] = useState("");
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState(null);

  const handleCopy = (content, id) => {
    navigator.clipboard.writeText(content)
      .then(() => { setCopiedId(id); setTimeout(() => setCopiedId(null), 1800); })
      .catch(() => { setCopiedId("error_" + id); setTimeout(() => setCopiedId(null), 1800); });
  };
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  // Verifica no backend se OPENAI_API_KEY está configurada — sem expor a chave.
  useEffect(() => {
    async function checkStatus() {
      try {
        const res = await base44.functions.invoke('generateRoteiroIA', { check_only: true });
        setConfigured(!!res.data?.configured);
      } catch {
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
          const msgs = await loadMessages(activeConversaId);
          if (msgs.length > 0) {
            setMessages(msgs.map((m) => ({ role: m.role, content: m.conteudo })));
            setMsgOrder(msgs.length);
          }
        } else {
          // Busca ou cria conversa ativa
          const conversa = await getOrCreateConversa(pecaId);
          setConversaId(conversa.id);
          const msgs = await loadMessages(conversa.id);
          if (msgs.length > 0) {
            setMessages(msgs.map((m) => ({ role: m.role, content: m.conteudo })));
            setMsgOrder(msgs.length);
          }
          onConversaChange?.(conversa.id);
        }
      } catch (e) {
        console.error("Erro ao inicializar conversa", e);
      } finally {
        setLoadingHistory(false);
      }
    }
    initConversa();
  }, []);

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



  const buildStrategicBriefingQuestion = (text = "") => {
    const contextPrefix = getContextMessage();
    const contextLine = contextPrefix ? `\n\nContexto já identificado: ${contextPrefix}` : "";
    return `Antes de gerar os roteiros, preciso fechar a estratégia para eles não saírem soltos.${contextLine}\n\nMe responde, de forma direta:\n\n1. Qual é o objetivo principal? Ex.: venda direta, WhatsApp, reconhecimento, engajamento, prova social, lançamento, oferta.\n2. Qual é o formato/canal? Ex.: Reels, Stories, TikTok, Shorts, Ads ou orgânico.\n3. Esses roteiros serão usados por quanto tempo? Ex.: semana, 15 dias, mês inteiro ou campanha específica.\n4. Como vai funcionar a estratégia da campanha? Ex.: alternar venda direta, demonstração, prova social, urgência, bastidores.\n5. Como você quer o cronograma de postagens? Ex.: 2x por semana, 3x por semana, dias alternados, horários específicos ou deixar a IA sugerir.\n6. Qual é o CTA principal? Ex.: chamar no WhatsApp, visitar loja, comprar, comentar, salvar.\n\nDepois que você responder, eu gero os roteiros completos e já coloco o cronograma de postagem no PDF do videomaker.`;
  };

  const needsStrategicBriefing = (text = "") => {
    const lower = text.toLowerCase();
    const asksForRoteiros = hasStrongNewGenerationIntent(text);
    if (!asksForRoteiros) return false;

    const hasObjective = /(objetivo|venda direta|vender|whatsapp|reconhecimento|engajamento|tr[aá]fego|lan[cç]amento|prova social|oferta|capta[cç][aã]o)/i.test(lower);
    const hasFormat = /(formato|reels|stories|story|tiktok|shorts|ads|an[uú]ncio|org[aâ]nico|tr[aá]fego pago)/i.test(lower);
    const hasPeriod = /(m[eê]s inteiro|mensal|semana|15 dias|quinzena|campanha|at[eé] acabar|durante o m[eê]s)/i.test(lower);
    const hasStrategy = /(estrat[eé]gia|alternar|funil|aquecimento|prova|urg[eê]ncia|demonstra[cç][aã]o|bastidores|obje[cç][aã]o|calend[aá]rio)/i.test(lower);
    const hasSchedule = /(cronograma|postagem|postagens|postar|datas|hor[aá]rios|dias alternados|vezes por semana|diariamente)/i.test(lower);
    const hasCta = /(cta|chamar|chama|whatsapp|comprar|visitar|loja|comentar|salvar|seguir)/i.test(lower);

    // Se faltar qualquer bloco estratégico essencial, primeiro pergunta e só depois gera.
    return !(hasObjective && hasFormat && hasPeriod && hasStrategy && hasSchedule && hasCta);
  };

  const isStrategicBriefingAnswer = () => {
    const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
    return !!lastAssistant?.content?.includes("Antes de gerar os roteiros, preciso fechar a estratégia");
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
    if (!configured) {
      setError("Configure a chave OPENAI_API_KEY em Base44 Dashboard → Settings → Secrets para usar o Roteiro IA.");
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
    if (conversaId) saveMessage(conversaId, "user", text, userOrder).catch(() => {});

    if (needsStrategicBriefing(text) && !isStrategicBriefingAnswer()) {
      const question = buildStrategicBriefingQuestion(text);
      const aiOrder = userOrder + 1;
      setMsgOrder(aiOrder);
      setMessages((prev) => [...prev, { role: "assistant", content: question }]);
      if (conversaId) {
        saveMessage(conversaId, "assistant", question, aiOrder).catch(() => {});
        updateConversa(conversaId, question, {}).catch(() => {});
        onConversaChange?.(conversaId);
      }
      setLoading(false);
      return;
    }

    try {
      const apiBase = newMessages.filter((m, i) => !(i === 0 && m === WELCOME_MESSAGE));
      const contextPrefix = getContextMessage();
      const isNewGeneration = hasStrongNewGenerationIntent(text) || isStrategicBriefingAnswer();

      // Para nova leva de roteiros, não envia histórico antigo. Isso evita contaminação e Vídeo 5/6/7/8.
      const historyForAPI = isNewGeneration
        ? [{ role: "user", content: buildCleanGenerationMessage(text) }]
        : apiBase.map((m, i) => {
            if (m.role === "user" && i === 0 && contextPrefix) {
              return { role: "user", content: `${contextPrefix}\n\n${m.content}` };
            }
            return { role: m.role, content: m.content };
          });

      let responseText = await sendMessageToAgent(historyForAPI);
      responseText = await rewriteWeakRoteiros(historyForAPI, responseText, text);
      const parsed = parseAgentResponse(responseText);

      if (parsed.type === "roteiros") {
        const data = parsed.data;
        setRoteiros(data.ideias);
        setBriefing(data.resumo_briefing || "");

        if (pecaId) {
          saveRoteiros(pecaId, data);
          try {
            await base44.entities.PecaConteudo.update(pecaId, {
              roteiros_ia: JSON.stringify(data),
              status_roteiro: "gerado",
            });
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
            await base44.entities.PecaConteudo.update(pecaId, {
              roteiros_ia: JSON.stringify(updatedData),
              status_roteiro: "gerado",
            });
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
    try { await archiveAndNew(conversaId, pecaId); } catch {}
    if (pecaId) clearRoteiros(pecaId);
    onConversaChange?.(null); // Sinaliza para o pai criar novo chat (incrementa chatKey)
  };

  // Detecta se há roteiros em formato texto nas mensagens
  const hasTextRoteiros = messages.some(
    (m) => m.role === "assistant" && (m.content.includes("**Vídeo") || m.content.includes("**Take 1"))
  );
  const lastRoteiroText = [...messages].reverse().find(
    (m) => m.role === "assistant" && (m.content.includes("**Vídeo") || m.content.includes("**Take 1"))
  )?.content || "";

  const hasApiKey = configured === true;

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      {showHeader && (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-next-pink" />
            <div>
              <h2 className="font-black text-foreground">Assistente de Roteiros IA</h2>
              {pecaNome && <p className="text-xs text-muted-foreground">{pecaNome}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* PDF export — formato texto (novo) */}
            {hasTextRoteiros && (
              <>
                <button type="button"
                  onClick={() => exportPDFCliente(lastRoteiroText, clienteNome)}
                  className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground hover:opacity-80">
                  <Printer className="h-3.5 w-3.5" /> PDF Cliente
                </button>
                <button type="button"
                  onClick={() => exportPDFVideomaker(lastRoteiroText, clienteNome)}
                  className="flex items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white hover:bg-next-pink/90">
                  <Printer className="h-3.5 w-3.5" /> PDF Videomaker
                </button>
              </>
            )}
            {/* PDF export — formato JSON estruturado (contexto de Peça) */}
            {roteiros && !hasTextRoteiros && (
              <>
                <button type="button" onClick={() => printRoteiroCliente(roteiros, briefing)}
                  className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground hover:opacity-80">
                  <Printer className="h-3.5 w-3.5" /> PDF Cliente
                </button>
                <button type="button" onClick={() => printRoteiroVideomaker(roteiros, briefing)}
                  className="flex items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white hover:bg-next-pink/90">
                  <Printer className="h-3.5 w-3.5" /> PDF Videomaker
                </button>
              </>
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
          ⚠️ Configure <strong>OPENAI_API_KEY</strong> em <strong>Base44 Dashboard → Settings → Secrets</strong> para liberar o Assistente de Roteiros IA.
        </div>
      )}

      {/* Chat box */}
      <div className="flex flex-col rounded-2xl border border-border bg-card overflow-hidden">
        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-[280px] max-h-[380px]">
          {loadingHistory && (
            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico...
            </div>
          )}
          {messages.map((msg, i) => (
            <div key={i}>
              <MessageBubble msg={msg} onCopy={handleCopy} copiedId={copiedId} msgId={i} />
              {msg.role === "assistant" && isRoteiroContent(msg.content) && (
                <div className="ml-11">
                  <MessageActions
                    content={msg.content}
                    clienteNome={clienteNome}
                    canal={canal}
                    copiedId={copiedId}
                    msgId={i}
                    onCopy={handleCopy}
                  />
                </div>
              )}
            </div>
          ))}
          {loading && <TypingIndicator />}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="border-t border-border p-3">
          {error && (
            <p className="mb-2 text-xs text-red-400 px-1">{error}</p>
          )}
          <div className="flex gap-2">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={hasApiKey ? "Descreva o vídeo que quer criar... (Enter para enviar)" : "Configure a API Key primeiro"}
              disabled={!hasApiKey || loading}
              rows={2}
              className="flex-1 resize-none rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-next-pink/30 disabled:opacity-50"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!input.trim() || !hasApiKey || loading}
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
