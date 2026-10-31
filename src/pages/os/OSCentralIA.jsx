// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { invokeNextosAI } from "@/services/ai/nextosAIClient";
import { useAuth } from "@/lib/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, CheckCircle2, ChevronRight, Clock,
  Copy, Download, Loader2, Menu, Plus, Send, User, X, XCircle,
} from "lucide-react";
import { AIMessageContent } from "@/components/os/AIMessageContent";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import { MobileChatDrawer } from "@/components/os/MobileChatDrawer";
import { AudioTranscriptionButton } from "@/components/os/AudioTranscriptionButton";
import { useAutoResizeChatTextarea } from "@/hooks/useAutoResizeChatTextarea";
import {
  createNewConversa, downloadConversationText, getOrCreateConversa,
  loadMessages, makeConversationTitle, saveMessage, updateConversa,
} from "@/features/os/roteiros/conversaIAService";
import { exportRelatorioPDF } from "@/features/os/centralIA/exportRelatorioPDF";
import {
  executeAction, normalizeCentralAgentResponse, buildActionResultMessage,
} from "@/features/os/centralIA/centralIAActions";
import { normalizeAIContent } from "@/services/ai/aiResponse";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { safeErrorLog } from "@/lib/safe-error";
import { AIAssistantAvatar } from "@/components/os/AIAssistantAvatar";
import { authorizedDataService } from "@/services/access/access.service";
import { fetchAICached, getCachedAIMessages, getRememberedAIConversation, rememberAIConversation } from "@/features/os/roteiros/aiHistoryCache";

const ACTION_QUERY_KEYS = {
  Cliente: [nextOsKeys.clientes()],
  Contrato: [nextOsKeys.contratos(), nextOsKeys.clientes(), nextOsKeys.ciclos()],
  CicloMensal: [nextOsKeys.ciclos(), nextOsKeys.tarefas(), nextOsKeys.pecas()],
  Tarefa: [nextOsKeys.tarefas(), nextOsKeys.pecas(), nextOsKeys.ciclos()],
  PecaConteudo: [nextOsKeys.pecas(), nextOsKeys.tarefas(), nextOsKeys.ciclos()],
  Financeiro: [nextOsKeys.financeiro()],
  Catalogo: [nextOsKeys.catalogo()],
  Trabalho: [nextOsKeys.trabalhos()],
};

function invalidateActionResults(queryClient, results) {
  const queryKeys = [["central-ia-context"]];
  for (const result of results) {
    if (result?.success !== false) queryKeys.push(...(ACTION_QUERY_KEYS[result?.entity] || []));
  }
  const uniqueKeys = [...new Map(queryKeys.map((key) => [JSON.stringify(key), key])).values()];
  void Promise.all(uniqueKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function detectReport(content) {
  if (!content) return false;
  const lower = content.toLowerCase();
  return (
    (content.includes("|") && content.includes("---")) ||
    lower.includes("relatório") ||
    lower.includes("resumo executivo") ||
    (lower.includes("análise") && content.length > 600) ||
    (content.includes("##") && content.length > 800)
  );
}

const SUGESTOES = [
  "Listar tarefas atrasadas",
  "Resumir situação dos clientes ativos",
  "Analisar gargalos da operação",
  "Sugerir prioridades da semana",
  "Cobranças em atraso",
  "Registrar um recebimento por PIX",
  "Repetir uma tarefa toda semana",
  "Quais clientes precisam de atenção?",
  "Gerar relatório financeiro do mês",
];

const WELCOME_MSG = {
  id: "welcome",
  role: "assistant",
  content: "Olá! 👋 Posso ajudar com:\n- **análises** de tarefas, clientes, ciclos e cobranças\n- **criação e edição** de registros\n- **registro de recebimentos** com sua confirmação\n- **relatórios** em PDF\n- **ações operacionais** com confirmação quando necessário\n\nDigite do seu jeito o que precisa ou escolha uma sugestão.",
  ts: null,
};

// ─── Chat component ───────────────────────────────────────────────────────────

function formatCentralMessages(msgs) {
  return msgs.map((m) => {
    const content = m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo;
    return { id: m.id, role: m.role, content, ts: m.created_date ? new Date(m.created_date) : null, isReport: detectReport(content) };
  });
}

function CentralIAChat({ activeConversaId, onConversaChange, conversationPending = false, companyBranding = {} }) {
  const [messages, setMessages] = useState(() => {
    const cached = activeConversaId ? getCachedAIMessages(activeConversaId) : null;
    return cached?.length ? formatCentralMessages(cached) : [WELCOME_MSG];
  });
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [conversaId, setConversaId] = useState(null);
  const [msgOrder, setMsgOrder] = useState(() => {
    const cached = activeConversaId ? getCachedAIMessages(activeConversaId) : null;
    return cached?.length ? Math.max(cached.length, ...cached.map((message) => Number(message.ordem) || 0)) : 0;
  });
  const [loadingHistory, setLoadingHistory] = useState(() => !activeConversaId || !getCachedAIMessages(activeConversaId));
  const [copied, setCopied] = useState(null);
  const bottomRef = useRef(null);
  const textareaRef = useAutoResizeChatTextarea(input);
  const queryClient = useQueryClient();
  const { papel } = useAuth();

  useEffect(() => {
    let mounted = true;
    async function init() {
      const cached = activeConversaId ? getCachedAIMessages(activeConversaId) : null;
      setLoadingHistory(!cached);
      setMessages(cached?.length ? formatCentralMessages(cached) : [WELCOME_MSG]);
      setMsgOrder(cached?.length ? Math.max(cached.length, ...cached.map((m) => Number(m.ordem) || 0)) : 0);
      if (conversationPending && !activeConversaId) {
        setConversaId(null);
        setLoadingHistory(false);
        return;
      }
      try {
        if (activeConversaId) {
          setConversaId(activeConversaId);
          const msgs = await fetchAICached("messages", activeConversaId, () => loadMessages(activeConversaId));
          if (!mounted) return;
          if (msgs.length > 0) {
            setMessages(formatCentralMessages(msgs));
            setMsgOrder(Math.max(msgs.length, ...msgs.map((message) => Number(message.ordem) || 0)));
          }
        } else {
          const conversa = await getOrCreateConversa(null, "central_ia");
          setConversaId(conversa.id);
          const msgs = await fetchAICached("messages", conversa.id, () => loadMessages(conversa.id));
          if (!mounted) return;
          if (msgs.length > 0) {
            setMessages(formatCentralMessages(msgs));
            setMsgOrder(Math.max(msgs.length, ...msgs.map((message) => Number(message.ordem) || 0)));
          }
          onConversaChange?.(conversa.id);
        }
      } catch (e) {
        console.error("Erro ao inicializar Central IA", safeErrorLog(e, "Inicializacao da Central IA indisponivel."));
      } finally {
        if (mounted) {
          setLoadingHistory(false);
          setTimeout(() => bottomRef.current?.scrollIntoView?.({ behavior: "smooth" }), 100);
        }
      }
    }
    void init();
    return () => { mounted = false; };
  }, []);

  const sendMessage = async (text) => {
    const userText = text || input.trim();
    // Nenhuma mensagem pode ser enviada antes da conversa estar confirmada.
    if (!userText || loading || loadingHistory || !conversaId || conversationPending) return;
    setInput("");

    const userMsg = { id: Date.now(), role: "user", content: userText, ts: new Date() };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    const userOrder = msgOrder + 1;
    setMsgOrder(userOrder);
    setLoading(true);
    setTimeout(() => bottomRef.current?.scrollIntoView?.({ behavior: "smooth" }), 50);

    if (conversaId) {
      saveMessage(conversaId, "user", userText, userOrder).catch(() => {});
      updateConversa(conversaId, userText, { titulo: makeConversationTitle(userText, "Nova conversa") }).catch(() => {});
      onConversaChange?.(conversaId);
    }

    try {
      const authorizedMessages = newMessages
        .filter((m) => m.id !== "welcome")
        .slice(-12)
        .map((m) => {
          const raw = m.role === "assistant" ? normalizeAIContent(m.content) : String(m.content || "");
          const max = m.role === "assistant" ? 2400 : 4000;
          if (raw.length <= max) return { role: m.role, content: raw };
          const half = Math.floor((max - 9) / 2);
          return { role: m.role, content: `${raw.slice(0, half)}\n[…]\n${raw.slice(-half)}` };
        });

      const response = await invokeNextosAI("central-ia", { messages: authorizedMessages });

      const { cleanText, actions, confirms } = normalizeCentralAgentResponse(response);

      // Execute immediate actions
      const executionResults = [];
      if (actions.length > 0) {
        for (const action of actions) {
          try {
            const result = await executeAction(action);
            executionResults.push(result);
          } catch (execErr) {
            executionResults.push({ success: false, operation: action.operation, entity: action.entity, error: execErr.message });
          }
        }
        invalidateActionResults(queryClient, executionResults);
      }

      const isReport = detectReport(cleanText);
      const aiOrder = userOrder + 1;
      setMsgOrder(aiOrder);

      const aiMsg = {
        id: Date.now() + 1,
        role: "assistant",
        content: cleanText,
        ts: new Date(),
        isReport,
        executionResults: executionResults.length > 0 ? executionResults : undefined,
        pendingConfirms: confirms.length > 0 ? confirms : undefined,
      };
      setMessages((prev) => [...prev, aiMsg]);
      setTimeout(() => bottomRef.current?.scrollIntoView?.({ behavior: "smooth" }), 100);

      const persistContent = actions.length > 0
        ? `${cleanText}\n\n[AÇÕES EXECUTADAS]\n${buildActionResultMessage(executionResults)}`
        : cleanText;

      if (conversaId) {
        saveMessage(conversaId, "assistant", persistContent, aiOrder).catch(() => {});
        updateConversa(conversaId, cleanText, isReport ? { possui_relatorio: true } : {}).catch(() => {});
        onConversaChange?.(conversaId);
      }
    } catch (err) {
      setMessages((prev) => [...prev, {
        id: Date.now(), role: "assistant",
        content: `Erro ao processar: ${err?.message || "tente novamente."}`,
        ts: new Date(), isError: true,
      }]);
    } finally {
      setLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView?.({ behavior: "smooth" }), 100);
    }
  };

  const handleCopy = (content, id) => {
    navigator.clipboard.writeText(normalizeAIContent(content));
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleDownloadConversation = () => {
    const exportable = messages.filter((m) => m.id !== "welcome");
    if (exportable.length <= 0) return;
    downloadConversationText(exportable, "central-ia");
  };

  const handleConfirm = async (confirmAction, msgId) => {
    setMessages((prev) => prev.map((m) =>
      m.id === msgId ? { ...m, pendingConfirms: m.pendingConfirms?.filter((c) => c !== confirmAction) } : m
    ));
    setLoading(true);
    let result;
    try {
      result = await executeAction(confirmAction, { humanConfirmed: true });
      invalidateActionResults(queryClient, [result]);
    } catch (err) {
      result = { success: false, operation: confirmAction.operation, entity: confirmAction.entity, error: err.message };
    }
    setMessages((prev) => [...prev, {
      id: Date.now(),
      role: "assistant",
      content: result.success
        ? `✅ **Ação confirmada:** ${buildActionResultMessage([result])}`
        : `❌ **Falha na execução:** ${result.error}`,
      ts: new Date(),
    }]);
    setLoading(false);
    setTimeout(() => bottomRef.current?.scrollIntoView?.({ behavior: "smooth" }), 100);
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendMessage(); }
  };

  const isFirstMessage = messages.length <= 1;

  return (
    <div className="os-ai-chat flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card min-h-0">
      <div className="os-ai-chat-messages min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden space-y-4 p-3 sm:p-4">
        {loadingHistory && (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico...
          </div>
        )}
        {messages.map((msg) => (
          <MessageBubble
            key={msg.id}
            msg={msg}
            copied={copied === msg.id}
            onCopy={() => handleCopy(msg.content, msg.id)}
            onDownloadPDF={() => exportRelatorioPDF(normalizeAIContent(msg.content), "Relatório Central IA", "", companyBranding)}
            onConfirm={(action) => handleConfirm(action, msg.id)}
          />
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <AIAssistantAvatar size="sm" />
            <div className="flex gap-1">
              {[0, 150, 300].map((d) => (
                <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${d}ms` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {isFirstMessage && !loadingHistory && Boolean(conversaId) && (
        <div className="os-ai-suggestions border-t border-border px-4 py-3">
          <p className="mb-2 text-xs text-muted-foreground">Sugestões de comandos:</p>
          <div className="flex flex-wrap gap-2">
            {SUGESTOES.filter((s) => papel === "admin" || (papel === "producao" ? !/financeiro|cobran|clientes ativos/i.test(s) : /clientes/i.test(s))).map((s) => (
              <button key={s} type="button" onClick={() => void sendMessage(s)}
                className="flex items-center gap-1 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs text-foreground hover:border-next-pink/30 hover:bg-next-pink/5 hover:text-next-pink transition-colors">
                <ChevronRight className="h-3 w-3" /> {s}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="os-ai-composer border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4">
        {messages.length > 1 && (
          <div className="mb-3 flex justify-end">
            <button type="button" onClick={handleDownloadConversation}
              className="hidden items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground hover:opacity-80 sm:flex">
              <Download className="h-3.5 w-3.5" /> Baixar histórico
            </button>
          </div>
        )}
        <div className="os-ai-composer-row flex min-w-0 items-end gap-2 sm:gap-3">
          <textarea ref={textareaRef} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={handleKey}
            aria-label="Mensagem para Central IA" placeholder="Mensagem..."
            rows={1} disabled={loading || loadingHistory || !conversaId || conversationPending}
            className="os-ai-composer-input min-w-0 flex-1 resize-none rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none disabled:opacity-50" />
          <AudioTranscriptionButton disabled={loading || loadingHistory || !conversaId || conversationPending} onTranscribed={(text) => setInput((current) => current ? `${current}\n${text}` : text)} />
          <button type="button" onClick={() => void sendMessage()} disabled={loading || loadingHistory || !conversaId || conversationPending || !input.trim()}
            className="os-ai-send-button flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-next-pink text-white disabled:opacity-40 hover:bg-next-pink/90">
            <Send className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          Ações sensíveis exigem confirmação.
        </p>
      </div>
    </div>
  );
}

// ─── Message bubble ───────────────────────────────────────────────────────────

function confirmationButtonClass(confirm) {
  if (confirm?.operation === "settle") {
    return "border-green-500/30 bg-green-500/10 text-green-400 hover:bg-green-500/20";
  }
  if (confirm?.operation === "repeat") {
    return "border-next-pink/30 bg-next-pink/10 text-next-pink hover:bg-next-pink/20";
  }
  if (["delete", "archive"].includes(String(confirm?.operation || ""))) {
    return "border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20";
  }
  return "border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20";
}

function MessageBubble({ msg, onCopy, onDownloadPDF, copied, onConfirm }) {
  const isUser = msg.role === "user";
  const isError = msg.isError;

  return (
    <div className={`os-ai-message-row flex min-w-0 gap-3 ${isUser ? "os-ai-message-row--user flex-row-reverse" : "os-ai-message-row--assistant"}`}>
      {isUser
        ? <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-foreground/10"><User className="h-4 w-4 text-foreground/50" /></div>
        : <AIAssistantAvatar size="sm" />}

      <div className={`os-ai-message-stack flex min-w-0 max-w-[92%] flex-col space-y-1 ${isUser ? "items-end" : "items-start"}`}>
        <div className={`os-ai-message rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser ? "os-ai-message--user bg-next-pink/10 text-foreground"
          : isError ? "border border-red-500/20 bg-red-500/5 text-red-400"
          : "os-ai-message--assistant border border-border bg-secondary text-foreground"
        }`}>
          {isUser ? (
            <p className="whitespace-pre-wrap">{msg.content}</p>
          ) : (
            <AIMessageContent content={msg.content} />
          )}
        </div>

        {msg.executionResults && msg.executionResults.length > 0 && (
          <div className="mt-1 rounded-xl border border-border bg-card p-3 space-y-1 w-full">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
              {msg.executionResults.every((result) => result.success) ? "Ajustes aplicados" : "Resultado dos ajustes"}
            </p>
            {msg.executionResults.map((r, i) => (
              <div key={i} className={`flex items-center gap-2 text-xs ${r.success ? "text-green-400" : "text-red-400"}`}>
                {r.success ? <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" /> : <XCircle className="h-3.5 w-3.5 flex-shrink-0" />}
                <span>{r.success ? `${r.entity === "PecaConteudo" ? "Entregável" : r.entity === "CicloMensal" ? "Ciclo" : r.entity} ${r.operation === "create" ? "criado" : r.operation === "update" ? "atualizado" : "arquivado"}` : `${r.entity === "PecaConteudo" ? "Entregável" : r.entity === "CicloMensal" ? "Ciclo" : r.entity}: ${r.error}`}</span>
              </div>
            ))}
          </div>
        )}

        {msg.pendingConfirms && msg.pendingConfirms.length > 0 && (
          <div className="mt-1 space-y-2 w-full">
            {msg.pendingConfirms.map((confirm, i) => (
              <div key={i} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                <div className="flex items-start gap-2 mb-2">
                  <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-300">{confirm.confirmMessage}</p>
                </div>
                <button type="button" onClick={() => onConfirm(confirm)}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${confirmationButtonClass(confirm)}`}>
                  {confirm.actionLabel || "Confirmar ação"}
                </button>
              </div>
            ))}
          </div>
        )}

        {!isUser && (
          <div className="os-ai-action-strip flex min-w-0 flex-wrap items-center gap-1.5 px-1">
            <button type="button" onClick={onCopy}
              className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors">
              <Copy className="h-2.5 w-2.5" />
              {copied ? "Copiado!" : "Copiar"}
            </button>
            {!isError && msg.isReport && (
              <button type="button" onClick={onDownloadPDF}
                className="flex items-center gap-1 rounded-lg border border-next-pink/30 bg-next-pink/10 px-2 py-1 text-[10px] font-semibold text-next-pink hover:bg-next-pink/20 transition-colors">
                <Download className="h-2.5 w-2.5" />
                PDF
              </button>
            )}
            {msg.ts && (
              <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <Clock className="h-2.5 w-2.5" />
                {msg.ts.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function OSCentralIA() {
  const { empresaId = "" } = useAuth();
  const [activeConversaId, setActiveConversaId] = useState(() => getRememberedAIConversation("central_ia"));
  const [chatKey, setChatKey] = useState(0);
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [creatingChat, setCreatingChat] = useState(false);
  const [newChatError, setNewChatError] = useState("");
  const [companyBranding, setCompanyBranding] = useState({});

  useEffect(() => {
    let active = true;
    void authorizedDataService.getCompanyBranding()
      .then((branding) => { if (active) setCompanyBranding(branding || {}); })
      .catch(() => { if (active) setCompanyBranding({}); });
    return () => { active = false; };
  }, [empresaId]);

  const handleConversaChange = (id) => {
    if (id) rememberAIConversation("central_ia", id);
    setSidebarRefresh((r) => r + 1);
    if (id === null) {
      setActiveConversaId(null);
      setChatKey((k) => k + 1);
    } else {
      setActiveConversaId(id);
    }
  };

  const handleSelectConversa = (id) => {
    if (id === activeConversaId) {
      setMobileSidebarOpen(false);
      return;
    }
    rememberAIConversation("central_ia", id);
    setActiveConversaId(id);
    setChatKey((k) => k + 1);
    setMobileSidebarOpen(false);
  };

  const handleNewChat = () => {
    if (creatingChat) return;
    const previousId = activeConversaId;
    setCreatingChat(true);
    setNewChatError("");
    setActiveConversaId(null);
    setChatKey((k) => k + 1);
    setMobileSidebarOpen(false);

    void createNewConversa("central_ia")
      .then((nova) => {
        rememberAIConversation("central_ia", nova.id);
        setActiveConversaId(nova.id);
        setSidebarRefresh((r) => r + 1);
        setChatKey((k) => k + 1);
      })
      .catch((error) => {
        setNewChatError(error?.message || "Não foi possível criar a nova conversa.");
        setActiveConversaId(previousId);
        setChatKey((k) => k + 1);
      })
      .finally(() => setCreatingChat(false));
  };

  return (
    <div className="os-ai-page flex h-full min-h-0 flex-col overflow-hidden">
      <div className="os-ai-page-header mb-4 flex items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button type="button" onClick={() => setMobileSidebarOpen(true)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-foreground/60 hover:text-foreground xl:hidden"
            title="Abrir histórico" aria-label="Abrir histórico">
            <Menu className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => setSidebarOpen((v) => !v)} className="hidden rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground xl:flex" title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}>
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-black text-foreground">Central IA</h1>
            <p className="hidden text-xs text-muted-foreground sm:block">Consulta, automação e relatórios</p>
          </div>
        </div>
        <button type="button" aria-label="Novo chat" title="Novo chat" onClick={handleNewChat} disabled={creatingChat} className="os-mobile-compact-action inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white disabled:opacity-70 xl:hidden"><Plus className="h-3.5 w-3.5" /> Novo</button>
      </div>

      <div className="flex flex-1 gap-4 min-h-0 overflow-hidden">
        {sidebarOpen && (
          <div className="hidden xl:block">
          <ConversasSidebar
            activeConversaId={activeConversaId}
            onSelect={handleSelectConversa}
            onNewChat={handleNewChat}
            refresh={sidebarRefresh}
            tipo="central_ia"
          />
          </div>
        )}
        <CentralIAChat
          key={chatKey}
          activeConversaId={activeConversaId}
          onConversaChange={handleConversaChange}
          conversationPending={creatingChat}
          companyBranding={companyBranding}
        />
      </div>
      {newChatError ? <p className="mt-2 text-xs text-red-400">{newChatError}</p> : null}
      <MobileChatDrawer open={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)}>
        <ConversasSidebar activeConversaId={activeConversaId} onSelect={handleSelectConversa} onNewChat={handleNewChat} refresh={sidebarRefresh} tipo="central_ia" />
      </MobileChatDrawer>
    </div>
  );
}
