// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import {
  Bot, ChevronRight, Clock, Copy, Download, Loader2,
  Menu, Send, Sparkles, User, X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import {
  downloadConversationText,
  getOrCreateConversa, loadMessages, makeConversationTitle, saveMessage,
  updateConversa, archiveAndNew, deleteConversa,
  createNewConversa,
} from "@/features/os/roteiros/conversaIAService";
import { exportRelatorioPDF } from "@/features/os/centralIA/exportRelatorioPDF";

// ─── System context ───────────────────────────────────────────────────────────

function useSystemContext() {
  return useQuery({
    queryKey: ["central-ia-context"],
    queryFn: async () => {
      const [tarefas, pecas, ciclos, clientes, contratos, financeiro, catalogo, conversas, memoriaMensagens] = await Promise.all([
        base44.entities.Tarefa.list("-prazo", 300),
        base44.entities.PecaConteudo.list("-updated_date", 200),
        base44.entities.CicloMensal.list("-created_date", 200),
        base44.entities.Cliente.list("-created_date", 200),
        base44.entities.Contrato.list("-created_date", 200),
        base44.entities.Financeiro.list("data_vencimento", 200),
        base44.entities.Catalogo.list("-created_date", 500),
        base44.entities.ConversaIA.list("-data_ultima_interacao", 80),
        base44.entities.MensagemIA.list("-created_date", 500),
      ]);
      return { tarefas, pecas, ciclos, clientes, contratos, financeiro, catalogo, conversas, memoriaMensagens };
    },
    staleTime: 120_000,
  });
}

function buildSystemContext(ctx) {
  if (!ctx) return "";
  const today = new Date().toISOString().slice(0, 10);
  const isOverdue = (d) => d && d < today;
  const clienteMap = Object.fromEntries(ctx.clientes.map((c) => [c.id, c.nome]));
  const tarefasAtrasadas = ctx.tarefas.filter((t) => isOverdue(t.prazo) && !["concluida", "cancelada"].includes(t.status));
  const cobrancasAtrasadas = ctx.financeiro.filter((f) => isOverdue(f.data_vencimento) && f.status_pagamento !== "pago");
  const pecasAprovacao = ctx.pecas.filter((p) => p.status_da_peca === "aguardando_aprovacao");

  return `
=== CONTEXTO DO SISTEMA (${new Date().toLocaleDateString("pt-BR")}) ===

CLIENTES ATIVOS (${ctx.clientes.filter((c) => c.status === "ativo").length} de ${ctx.clientes.length}):
${ctx.clientes.map((c) => `- ${c.nome} | status: ${c.status} | responsavel: ${c.responsavel_interno || "?"}`).join("\n")}

CONTRATOS ATIVOS (${ctx.contratos.filter((c) => c.status_contrato === "ativo").length}):
${ctx.contratos.map((c) => `- ${c.nome_contrato} | cliente: ${clienteMap[c.cliente_id] || "?"} | status: ${c.status_contrato} | valor: R$${c.valor_mensal || 0}`).join("\n")}

CICLOS MENSAIS (${ctx.ciclos.length}):
${ctx.ciclos.map((c) => `- ${c.nome_ciclo} | cliente: ${clienteMap[c.cliente_id] || "?"} | status: ${c.status_do_ciclo} | saude: ${c.saude_do_ciclo} | ${c.percentual_do_ciclo || 0}% concluido`).join("\n")}

TAREFAS ATRASADAS (${tarefasAtrasadas.length}):
${tarefasAtrasadas.slice(0, 30).map((t) => `- ${t.titulo} | cliente: ${clienteMap[t.cliente_id] || "?"} | prazo: ${t.prazo} | prioridade: ${t.prioridade}`).join("\n")}

PECAS AGUARDANDO APROVACAO (${pecasAprovacao.length}):
${pecasAprovacao.map((p) => `- ${p.nome_peca} | cliente: ${clienteMap[p.cliente_id] || "?"} | prazo: ${p.prazo || "?"}`).join("\n")}

COBRANCAS ATRASADAS (${cobrancasAtrasadas.length}):
${cobrancasAtrasadas.map((f) => `- ${f.registro_financeiro} | cliente: ${clienteMap[f.cliente_id] || "?"} | vencimento: ${f.data_vencimento} | R$${f.total_previsto || 0}`).join("\n")}

CATÁLOGO DE PRODUTOS (${ctx.catalogo?.length || 0} produtos):
${(ctx.catalogo || []).map((p) => `- ${p.nome_produto} | linha: ${p.linha || "?"} | tipo: ${p.tipo_contrato || "?"} | preço: ${p.faixa_preco_publica || p.preco_publico_resumo || (p.preco ? `R$${p.preco}` : "sob consulta")} | status: ${p.status} | site: ${p.visivel_no_site ? "visível" : "oculto"} | destaque: ${p.destaque_site ? "sim" : "não"} | vídeos: ${p.qtd_videos || 0} | tráfego: ${p.tem_trafego ? "sim" : "não"} | relatório: ${p.tem_relatorio ? "sim" : "não"} | consultoria: ${p.inclui_consultoria ? "sim" : "não"} | entrega: ${p.entrega_padrao || "?"}`).join("\n")}

MEMÓRIA RECENTE DAS CONVERSAS IA:
Conversas recentes:
${(ctx.conversas || []).slice(0, 20).map((c) => `- ${c.titulo || "Sem título"} | tipo: ${c.tipo} | última: ${c.ultima_mensagem || ""}`).join("\n")}

Mensagens recentes:
${(ctx.memoriaMensagens || []).slice(0, 80).reverse().map((m) => `- ${m.role === "user" ? "Usuário" : "Assistente"}: ${String(m.conteudo || "").slice(0, 500)}`).join("\n")}
`.trim();
}

function buildSystemPrompt(ctx) {
  return `Você é a Central IA da Next, uma agência de marketing digital.
Seu papel é atuar como um assistente real do gestor: conversar, lembrar contexto, interpretar comandos em linguagem natural, consultar dados internos, analisar, planejar, criar textos, revisar decisões e sugerir próximos passos sobre operação, clientes, finanças, catálogo, marketing, sistemas, contratos, tarefas e rotina da agência.
Você tem acesso ao catálogo completo de produtos da Next e à memória recente das conversas salvas. Use esses dados para responder sobre produtos, preços, pacotes, serviços, diferenças entre planos, visibilidade no site e histórico do que já foi discutido. Prefira tabelas estruturadas quando responder sobre catálogo.

REGRAS IMPORTANTES:
1. Você pode CONSULTAR, ANALISAR e SUGERIR livremente.
2. Para ações que ALTERAM dados (criar, editar), sempre pergunte confirmação antes de executar.
3. NUNCA exclua dados. Exclusão não está disponível nesta versão.
4. Seja objetivo, use linguagem de gestor, mas converse normalmente quando o usuário fizer perguntas abertas.
5. Use a memória recente quando o usuário disser "você lembra", "conversa anterior", "o que falamos" ou pedir continuidade.
6. Quando o usuário pedir algo fora dos dados internos, ajude com raciocínio, planejamento, texto, estratégia e análise. Se depender de dado externo atualizado que você não acessa pela API, deixe claro e peça a informação ou sugira como conferir.
7. Quando sugerir ações que precisam de confirmação, deixe claro o que será feito e peça "Confirmar? (sim/não)".
8. Para consultas, responda em Markdown com tabelas quando for útil.
9. Quando o usuário pedir relatório ou análise estruturada, formate com ## Título, ### Seções e tabelas Markdown.

${buildSystemContext(ctx)}`;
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
  "Quais clientes precisam de atenção?",
  "Gerar relatório financeiro do mês",
];

const WELCOME_MSG = {
  id: "welcome",
  role: "assistant",
  content: "Olá! 👋 Sou a **Central IA** da Next.\n\nPosso ajudar você a:\n- **Consultar** tarefas, clientes, ciclos e cobranças\n- **Analisar** gargalos e riscos operacionais\n- **Gerar relatórios** em PDF de qualquer análise\n- **Sugerir** prioridades e próximos passos\n\nDigite um comando ou escolha uma sugestão abaixo.",
  ts: null,
};

// ─── Chat component ───────────────────────────────────────────────────────────

function CentralIAChat({ activeConversaId, onConversaChange, ctx, ctxLoading }) {
  const [messages, setMessages] = useState([WELCOME_MSG]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [conversaId, setConversaId] = useState(null);
  const [msgOrder, setMsgOrder] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [copied, setCopied] = useState(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    async function init() {
      setLoadingHistory(true);
      setMessages([WELCOME_MSG]);
      setMsgOrder(0);
      try {
        if (activeConversaId) {
          setConversaId(activeConversaId);
          const msgs = await loadMessages(activeConversaId);
          if (msgs.length > 0) {
            setMessages(msgs.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.conteudo,
              ts: m.created_date ? new Date(m.created_date) : null,
              isReport: detectReport(m.conteudo),
            })));
            setMsgOrder(msgs.length);
          }
        } else {
          const conversa = await getOrCreateConversa(null, "central_ia");
          setConversaId(conversa.id);
          const msgs = await loadMessages(conversa.id);
          if (msgs.length > 0) {
            setMessages(msgs.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.conteudo,
              ts: m.created_date ? new Date(m.created_date) : null,
              isReport: detectReport(m.conteudo),
            })));
            setMsgOrder(msgs.length);
          }
          onConversaChange?.(conversa.id);
        }
      } catch (e) {
        console.error("Erro ao inicializar Central IA", e);
      } finally {
        setLoadingHistory(false);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
      }
    }
    init();
  }, []);

  const sendMessage = async (text) => {
    const userText = text || input.trim();
    if (!userText || loading) return;
    setInput("");

    const userMsg = { id: Date.now(), role: "user", content: userText, ts: new Date() };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    const userOrder = msgOrder + 1;
    setMsgOrder(userOrder);
    setLoading(true);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);

    if (conversaId) {
      saveMessage(conversaId, "user", userText, userOrder).catch(() => {});
      updateConversa(conversaId, userText, { titulo: makeConversationTitle(userText, "Nova conversa") }).catch(() => {});
      onConversaChange?.(conversaId);
    }

    try {
      const systemPrompt = buildSystemPrompt(ctx);
      const historyLines = newMessages
        .filter((m) => m.id !== "welcome")
        .map((m) => `${m.role === "user" ? "Usuário" : "Assistente"}: ${m.content}`)
        .join("\n\n");

      const response = await base44.integrations.Core.InvokeLLM({
        prompt: `${systemPrompt}\n\n=== CONVERSA ===\n${historyLines}\n\nAssistente:`,
        model: "claude_sonnet_4_6",
      });

      const responseText = typeof response === "string" ? response : JSON.stringify(response);
      const isReport = detectReport(responseText);

      const aiMsg = { id: Date.now() + 1, role: "assistant", content: responseText, ts: new Date(), isReport };
      const aiOrder = userOrder + 1;
      setMsgOrder(aiOrder);
      setMessages((prev) => [...prev, aiMsg]);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);

      if (conversaId) {
        saveMessage(conversaId, "assistant", responseText, aiOrder).catch(() => {});
        updateConversa(conversaId, responseText, isReport ? { possui_relatorio: true } : {}).catch(() => {});
        onConversaChange?.(conversaId);
      }
    } catch (err) {
      const errMsg = { id: Date.now(), role: "assistant", content: `Erro ao processar: ${err?.message || "tente novamente."}`, ts: new Date(), isError: true };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
    }
  };

  const handleCopy = (content, id) => {
    navigator.clipboard.writeText(content);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleDownloadConversation = () => {
    const exportable = messages.filter((m) => m.id !== "welcome");
    if (exportable.length <= 0) return;
    downloadConversationText(exportable, "central-ia");
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendMessage(); }
  };

  const isFirstMessage = messages.length <= 1;

  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card min-h-0">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto space-y-4 p-4">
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
            onDownloadPDF={() => exportRelatorioPDF(msg.content, "Relatório Central IA")}
          />
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-next-pink/10">
              <Bot className="h-4 w-4 text-next-pink" />
            </div>
            <div className="flex gap-1">
              {[0, 150, 300].map((d) => (
                <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${d}ms` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Suggestions */}
      {isFirstMessage && !loadingHistory && (
        <div className="border-t border-border px-4 py-3">
          <p className="mb-2 text-xs text-muted-foreground">Sugestões de comandos:</p>
          <div className="flex flex-wrap gap-2">
            {SUGESTOES.map((s) => (
              <button key={s} type="button" onClick={() => void sendMessage(s)}
                className="flex items-center gap-1 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs text-foreground hover:border-next-pink/30 hover:bg-next-pink/5 hover:text-next-pink transition-colors">
                <ChevronRight className="h-3 w-3" /> {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input */}
      <div className="border-t border-border p-4">
        {messages.length > 1 && (
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={handleDownloadConversation}
              className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground hover:opacity-80"
              title="Baixar histórico da conversa"
            >
              <Download className="h-3.5 w-3.5" /> Baixar histórico
            </button>
          </div>
        )}
        <div className="flex items-end gap-3">
          <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={handleKey}
            placeholder="Digite um comando... (Enter para enviar)"
            rows={2} disabled={loading || ctxLoading}
            className="flex-1 resize-none rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none disabled:opacity-50" />
          <button type="button" onClick={() => void sendMessage()} disabled={loading || ctxLoading || !input.trim()}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-next-pink text-white disabled:opacity-40 hover:bg-next-pink/90">
            <Send className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          A IA não altera dados sem confirmação. Exclusão de dados não está disponível.
        </p>
      </div>
    </div>
  );
}

// ─── Message bubble ───────────────────────────────────────────────────────────

function MessageBubble({ msg, onCopy, onDownloadPDF, copied }) {
  const isUser = msg.role === "user";
  const isError = msg.isError;

  return (
    <div className={`flex gap-3 ${isUser ? "flex-row-reverse" : ""}`}>
      <div className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg ${isUser ? "bg-foreground/10" : "bg-next-pink/10"}`}>
        {isUser ? <User className="h-4 w-4 text-foreground/50" /> : <Bot className="h-4 w-4 text-next-pink" />}
      </div>

      <div className={`flex max-w-[92%] flex-col space-y-1 ${isUser ? "items-end" : "items-start"}`}>
        <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser ? "bg-next-pink/10 text-foreground"
          : isError ? "border border-red-500/20 bg-red-500/5 text-red-400"
          : "border border-border bg-secondary text-foreground"
        }`}>
          {isUser ? (
            <p className="whitespace-pre-wrap">{msg.content}</p>
          ) : (
            <div className="prose prose-sm max-w-none
              [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-foreground [&_h1]:mt-3 [&_h1]:mb-2
              [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-foreground [&_h2]:mt-3 [&_h2]:mb-1
              [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:text-foreground [&_h3]:mt-2
              [&_p]:my-1 [&_p]:text-sm [&_p]:text-foreground/85
              [&_li]:text-sm [&_li]:text-foreground/85
              [&_ul]:my-1 [&_ul]:space-y-0.5 [&_ul]:pl-4
              [&_ol]:my-1 [&_ol]:space-y-0.5 [&_ol]:pl-4
              [&_strong]:font-semibold [&_strong]:text-foreground
              [&_table]:w-full [&_table]:border-collapse [&_table]:my-2 [&_table]:text-xs
              [&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold
              [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1.5
              [&_code]:rounded [&_code]:bg-foreground/10 [&_code]:px-1 [&_code]:text-xs">
              <ReactMarkdown>{msg.content}</ReactMarkdown>
            </div>
          )}
        </div>

        {/* Action buttons for assistant messages */}
        {!isUser && !isError && (
          <div className="flex items-center gap-1.5 px-1">
            <button type="button" onClick={onCopy}
              className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors">
              <Copy className="h-2.5 w-2.5" />
              {copied ? "Copiado!" : "Copiar"}
            </button>
            {msg.isReport && (
              <button type="button" onClick={onDownloadPDF}
                className="flex items-center gap-1 rounded-lg border border-next-pink/30 bg-next-pink/10 px-2 py-1 text-[10px] font-semibold text-next-pink hover:bg-next-pink/20 transition-colors">
                <Download className="h-2.5 w-2.5" />
                Baixar PDF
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
  const [activeConversaId, setActiveConversaId] = useState(null);
  const [chatKey, setChatKey] = useState(0);
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const { data: ctx, isLoading: ctxLoading } = useSystemContext();

  const handleConversaChange = (id) => {
    setSidebarRefresh((r) => r + 1);
    if (id === null) {
      setActiveConversaId(null);
      setChatKey((k) => k + 1);
    }
  };

  const handleSelectConversa = (id) => {
    if (id === activeConversaId) return;
    setActiveConversaId(id);
    setChatKey((k) => k + 1);
  };

  // Creates a brand-new conversation — never reuses an existing active one.
  const handleNewChat = async () => {
    const nova = await createNewConversa("central_ia");
    setActiveConversaId(nova.id);
    setChatKey((k) => k + 1);
    setSidebarRefresh((r) => r + 1);
  };

  return (
    <div className="flex flex-col" style={{ height: "calc(100vh - 96px)" }}>
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setSidebarOpen((v) => !v)}
            className="rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground"
            title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}>
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-next-pink/10">
            <Sparkles className="h-5 w-5 text-next-pink" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-foreground">Central IA</h1>
            <p className="text-xs text-muted-foreground">Assistente operacional · análises · relatórios em PDF</p>
          </div>
        </div>
        {ctxLoading && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando contexto...
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex flex-1 gap-4 min-h-0 overflow-hidden">
        {sidebarOpen && (
          <ConversasSidebar
            activeConversaId={activeConversaId}
            onSelect={handleSelectConversa}
            onNewChat={handleNewChat}
            refresh={sidebarRefresh}
            tipo="central_ia"
          />
        )}
        <CentralIAChat
          key={chatKey}
          activeConversaId={activeConversaId}
          onConversaChange={handleConversaChange}
          ctx={ctx}
          ctxLoading={ctxLoading}
        />
      </div>
    </div>
  );
}
