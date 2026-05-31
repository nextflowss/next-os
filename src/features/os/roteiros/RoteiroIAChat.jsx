// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Bot, Send, Loader2, Trash2, Printer, User, Sparkles } from "lucide-react";
import { sendMessageToAgent, parseAgentResponse, getSavedRoteiros, saveRoteiros, clearRoteiros } from "./roteiroAgent";
import { base44 } from "@/api/base44Client";
import { IdeiaCard, printRoteiroCliente, printRoteiroVideomaker } from "./RoteiroCard";
import { getOrCreateConversa, loadMessages, saveMessage, updateConversa, archiveAndNew, listConversas } from "./conversaIAService";

const WELCOME_MESSAGE = {
  role: "assistant",
  content: "Oi! 👋 Sou seu assistente de roteiros do **Next OS**.\n\nMe conta sobre o vídeo que você quer criar. Pode começar com:\n• O nicho ou segmento do cliente\n• O produto principal\n• O canal (Reels, TikTok, Stories, Shorts...)\n• Quantos vídeos você quer gerar\n\nVou fazer perguntas só se precisar de mais alguma info!",
};

function MessageBubble({ msg }) {
  const isUser = msg.role === "user";

  const formatted = msg.content
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br/>");

  return (
    <div className={`flex gap-3 ${isUser ? "flex-row-reverse" : ""}`}>
      <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${isUser ? "bg-next-pink" : "bg-secondary border border-border"}`}>
        {isUser
          ? <User className="h-4 w-4 text-white" />
          : <Bot className="h-4 w-4 text-next-pink" />}
      </div>
      <div className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
        isUser
          ? "rounded-tr-sm bg-next-pink text-white"
          : "rounded-tl-sm bg-secondary text-foreground"
      }`}>
        <span dangerouslySetInnerHTML={{ __html: formatted }} />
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

export function RoteiroIAChat({ pecaId, pecaNome, clienteNome, cicloNome, canal, tipoPeca, produto, onRoteirosSalvos, showHeader = true }) {
  // Carrega a chave da API do backend. Por motivos de segurança, a chave
  // não é visível no painel de configuração, mas é recuperada aqui para
  // enviar requisições à OpenAI.
  // null = verificando, true = configurado, false = não configurado
  const [configured, setConfigured] = useState(null);
  const [conversaId, setConversaId] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [msgOrder, setMsgOrder] = useState(0);
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [roteiros, setRoteiros] = useState(null);
  const [briefing, setBriefing] = useState("");
  const [error, setError] = useState("");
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

  // Carrega ou cria conversa ativa e restaura histórico ao montar
  useEffect(() => {
    async function initConversa() {
      setLoadingHistory(true);
      try {
        const conversa = await getOrCreateConversa(pecaId);
        setConversaId(conversa.id);
        const msgs = await loadMessages(conversa.id);
        if (msgs.length > 0) {
          setMessages(msgs.map((m) => ({ role: m.role, content: m.conteudo })));
          setMsgOrder(msgs.length);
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

  const handleSend = async () => {
    const text = input.trim();
    if (!text || loading) return;
    if (!configured) {
      setError("Configure a chave OPENAI_API_KEY em Base44 Dashboard → Settings → Secrets para usar o Roteiro IA.");
      return;
    }

    setError("");
    setInput("");

    const apiMessages = messages.filter((m) => m.role !== "assistant" || m !== WELCOME_MESSAGE);
    const contextPrefix = apiMessages.length === 0 ? getContextMessage() : null;
    const userContent = contextPrefix ? `${contextPrefix}\n\n${text}` : text;

    const newMessages = [...messages, { role: "user", content: text }];
    setMessages(newMessages);
    const userOrder = msgOrder + 1;
    setMsgOrder(userOrder);
    setLoading(true);

    // Persiste mensagem do usuário (não bloqueia o fluxo principal)
    if (conversaId) saveMessage(conversaId, "user", text, userOrder).catch(() => {});

    try {
      const historyForAPI = newMessages
        .filter((m, i) => !(i === 0 && m === WELCOME_MESSAGE))
        .map((m, i) => {
          if (m.role === "user" && i === 1 && contextPrefix) {
            return { role: "user", content: userContent };
          }
          return { role: m.role, content: m.content };
        });

      const responseText = await sendMessageToAgent(historyForAPI);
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
          updateConversa(conversaId, assistantContent).catch(() => {});
        }
      } else {
        const aiOrder = userOrder + 1;
        setMsgOrder(aiOrder);
        setMessages((prev) => [...prev, { role: "assistant", content: responseText }]);
        if (conversaId) {
          saveMessage(conversaId, "assistant", responseText, aiOrder).catch(() => {});
          updateConversa(conversaId, responseText).catch(() => {});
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
          if (m.role === "user" && i === 1 && getContextMessage()) {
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
    if (!window.confirm("Iniciar nova conversa? A conversa atual fica salva no histórico.")) return;
    try {
      const nova = await archiveAndNew(conversaId, pecaId);
      setConversaId(nova.id);
    } catch {}
    setMessages([WELCOME_MESSAGE]);
    setRoteiros(null);
    setBriefing("");
    setError("");
    setMsgOrder(0);
    if (pecaId) clearRoteiros(pecaId);
  };

  const handleOpenHistory = async () => {
    const next = !showHistory;
    setShowHistory(next);
    if (next && conversations.length === 0) {
      setLoadingConvs(true);
      try {
        const convs = await listConversas(15);
        setConversations(convs);
      } catch {} finally {
        setLoadingConvs(false);
      }
    }
  };

  const handleLoadConversa = async (id) => {
    setLoadingHistory(true);
    setShowHistory(false);
    try {
      const msgs = await loadMessages(id);
      setMessages(msgs.length > 0 ? msgs.map((m) => ({ role: m.role, content: m.conteudo })) : [WELCOME_MESSAGE]);
      setMsgOrder(msgs.length);
      setConversaId(id);
      setRoteiros(null);
      setBriefing("");
    } catch {
      setError("Erro ao carregar histórico da conversa.");
    } finally {
      setLoadingHistory(false);
    }
  };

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
            {roteiros && (
              <>
                <button
                  type="button"
                  onClick={() => printRoteiroCliente(roteiros, briefing)}
                  className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground hover:opacity-80"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Versão Cliente
                </button>
                <button
                  type="button"
                  onClick={() => printRoteiroVideomaker(roteiros, briefing)}
                  className="flex items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white hover:bg-next-pink/90"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Versão Videomaker
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleOpenHistory}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                showHistory ? "border-next-pink/30 bg-next-pink/10 text-next-pink" : "border-border bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              Histórico
            </button>
            {(roteiros || messages.length > 1) && (
              <button
                type="button"
                onClick={handleClear}
                className="rounded-xl border border-border bg-secondary p-2 text-xs text-muted-foreground hover:text-foreground"
                title="Nova conversa"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* API Key warning */}
      {/* Painel de histórico */}
      {showHistory && (
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="mb-3 text-sm font-bold text-foreground">Conversas anteriores</p>
          {loadingConvs ? (
            <p className="text-xs text-muted-foreground">Carregando...</p>
          ) : conversations.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma conversa salva ainda.</p>
          ) : (
            <div className="space-y-2">
              {conversations.map((c) => (
                <div key={c.id} className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${c.id === conversaId ? "border-next-pink/30 bg-next-pink/5" : "border-border bg-secondary"}`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-foreground">{c.titulo}</p>
                    <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{c.ultima_mensagem || "Sem mensagens"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] ${
                      c.status === "ativa" ? "border-green-500/20 bg-green-500/10 text-green-400" : "border-border text-muted-foreground"
                    }`}>{c.status}</span>
                    {c.id !== conversaId && (
                      <button
                        type="button"
                        onClick={() => handleLoadConversa(c.id)}
                        className="rounded-lg border border-border px-2 py-1 text-[10px] font-semibold text-foreground hover:border-next-pink/30 hover:text-next-pink"
                      >
                        Abrir
                      </button>
                    )}
                    {c.id === conversaId && <span className="text-[10px] text-next-pink font-semibold">Ativa</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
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
            <MessageBubble key={i} msg={msg} />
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