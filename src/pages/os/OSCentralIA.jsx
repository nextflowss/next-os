// @ts-nocheck
import { useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import { Bot, CheckCircle2, ChevronRight, Clock, Loader2, Send, Sparkles, User } from "lucide-react";
import ReactMarkdown from "react-markdown";

function useSystemContext() {
  return useQuery({
    queryKey: ["central-ia-context"],
    queryFn: async () => {
      const [tarefas, pecas, ciclos, clientes, contratos, financeiro] = await Promise.all([
        base44.entities.Tarefa.list("-prazo", 300),
        base44.entities.PecaConteudo.list("-updated_date", 200),
        base44.entities.CicloMensal.list("-created_date", 200),
        base44.entities.Cliente.list("-created_date", 200),
        base44.entities.Contrato.list("-created_date", 200),
        base44.entities.Financeiro.list("data_vencimento", 200),
      ]);
      return { tarefas, pecas, ciclos, clientes, contratos, financeiro };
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

COBRANÇAS ATRASADAS (${cobrancasAtrasadas.length}):
${cobrancasAtrasadas.map((f) => `- ${f.registro_financeiro} | cliente: ${clienteMap[f.cliente_id] || "?"} | vencimento: ${f.data_vencimento} | R$${f.total_previsto || 0}`).join("\n")}
`.trim();
}

function buildSystemPrompt(ctx) {
  return `Voce eh o assistente operacional interno da Next, uma agencia de marketing digital.
Seu papel eh interpretar comandos em linguagem natural do gestor e ajudar com consultas, analises e sugestoes.

REGRAS IMPORTANTES:
1. Voce pode CONSULTAR, ANALISAR e SUGERIR livremente.
2. Para acoes que ALTERAM dados (criar, editar), sempre pergunte confirmacao antes de executar.
3. NUNCA exclua dados. Exclusao nao esta disponivel nesta versao.
4. Seja objetivo, use linguagem de gestor.
5. Quando sugerir acoes que precisam de confirmacao, deixe claro o que sera feito e peca "Confirmar? (sim/nao)".
6. Para consultas, responda em Markdown.

${buildSystemContext(ctx)}`;
}

const SUGESTOES = [
  "Listar tarefas atrasadas",
  "Resumir situacao do cliente",
  "Analisar gargalos da operacao",
  "Sugerir prioridades da semana",
  "Gerar ideias de conteudo para um cliente",
  "Quais clientes precisam de atencao?",
  "Cobrancas em atraso",
];

export default function OSCentralIA() {
  const [messages, setMessages] = useState([
    {
      id: "welcome",
      role: "assistant",
      content: "Ola! Sou a Central IA da Next. Posso ajudar voce a:\n\n- **Consultar** tarefas, clientes, ciclos e cobranças\n- **Analisar** gargalos e riscos operacionais\n- **Sugerir** prioridades e ideias de conteudo\n- **Criar** ciclos, pecas e tarefas (com confirmacao)\n\nDigite um comando abaixo ou escolha uma sugestao.",
      ts: new Date(),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const bottomRef = useRef(null);

  const { data: ctx, isLoading: ctxLoading } = useSystemContext();

  const scrollToBottom = () => setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);

  const addMessage = (msg) => {
    const m = { id: Date.now() + Math.random(), ts: new Date(), ...msg };
    setMessages((prev) => [...prev, m]);
    return m;
  };

  const sendMessage = async (text) => {
    const userText = text || input.trim();
    if (!userText || loading) return;
    setInput("");
    addMessage({ role: "user", content: userText });
    setLoading(true);
    scrollToBottom();

    const newHistory = [...history, { role: "user", content: userText }];

    try {
      const systemPrompt = buildSystemPrompt(ctx);
      const conversationText = newHistory
        .map((m) => `${m.role === "user" ? "Usuario" : "Assistente"}: ${m.content}`)
        .join("\n\n");

      const response = await base44.integrations.Core.InvokeLLM({
        prompt: `${systemPrompt}\n\n=== CONVERSA ===\n${conversationText}\n\nAssistente:`,
        model: "claude_sonnet_4_6",
      });

      const responseText = typeof response === "string" ? response : JSON.stringify(response);
      const isActionConfirmed = responseText.includes("ACTION_CONFIRMED");

      addMessage({
        role: "assistant",
        content: isActionConfirmed ? responseText.replace("ACTION_CONFIRMED", "").trim() : responseText,
        isAction: isActionConfirmed,
      });

      setHistory([...newHistory, { role: "assistant", content: responseText }]);
    } catch (err) {
      addMessage({ role: "assistant", content: `Erro ao processar: ${err?.message || "tente novamente."}`, isError: true });
    } finally {
      setLoading(false);
      scrollToBottom();
    }
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  return (
    <div className="flex flex-col" style={{ height: "calc(100vh - 96px)" }}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-next-pink/10">
            <Sparkles className="h-5 w-5 text-next-pink" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-foreground">Central IA</h1>
            <p className="text-xs text-muted-foreground">Assistente operacional interno</p>
          </div>
        </div>
        {ctxLoading && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando contexto...
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex-1 overflow-y-auto space-y-4 p-4">
          {messages.map((msg) => (
            <MessageBubble key={msg.id} msg={msg} />
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-next-pink/10">
                <Bot className="h-4 w-4 text-next-pink" />
              </div>
              <div className="flex gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: "0ms" }} />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: "150ms" }} />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: "300ms" }} />
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {messages.length <= 1 && (
          <div className="border-t border-border px-4 py-3">
            <p className="mb-2 text-xs text-muted-foreground">Sugestoes de comandos:</p>
            <div className="flex flex-wrap gap-2">
              {SUGESTOES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void sendMessage(s)}
                  className="flex items-center gap-1 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs text-foreground hover:border-next-pink/30 hover:bg-next-pink/5 hover:text-next-pink transition-colors"
                >
                  <ChevronRight className="h-3 w-3" />
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-border p-4">
          <div className="flex items-end gap-3">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKey}
              placeholder="Digite um comando... (Enter para enviar, Shift+Enter para nova linha)"
              rows={2}
              disabled={loading || ctxLoading}
              className="flex-1 resize-none rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => void sendMessage()}
              disabled={loading || ctxLoading || !input.trim()}
              className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-next-pink text-white disabled:opacity-40 hover:bg-next-pink/90"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            A IA nao altera dados sem confirmacao. Exclusao de dados nao esta disponivel.
          </p>
        </div>
      </div>
    </div>
  );
}

function MessageBubble({ msg }) {
  const isUser = msg.role === "user";
  const isError = msg.isError;

  return (
    <div className={`flex gap-3 ${isUser ? "flex-row-reverse" : ""}`}>
      <div className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg ${isUser ? "bg-foreground/10" : "bg-next-pink/10"}`}>
        {isUser ? <User className="h-4 w-4 text-foreground/50" /> : <Bot className="h-4 w-4 text-next-pink" />}
      </div>

      <div className={`flex max-w-[80%] flex-col space-y-1 ${isUser ? "items-end" : "items-start"}`}>
        <div
          className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
            isUser
              ? "bg-next-pink/10 text-foreground"
              : isError
              ? "border border-red-500/20 bg-red-500/5 text-red-400"
              : "border border-border bg-secondary text-foreground"
          }`}
        >
          {isUser ? (
            <p className="whitespace-pre-wrap">{msg.content}</p>
          ) : (
            <div className="prose prose-sm max-w-none
              [&_h2]:mt-3 [&_h2]:mb-1 [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-foreground
              [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:text-foreground
              [&_p]:my-1 [&_p]:text-sm [&_p]:text-foreground/85
              [&_li]:text-sm [&_li]:text-foreground/85
              [&_ul]:my-1 [&_ul]:space-y-0.5 [&_ul]:pl-4
              [&_ol]:my-1 [&_ol]:space-y-0.5 [&_ol]:pl-4
              [&_strong]:font-semibold [&_strong]:text-foreground
              [&_code]:rounded [&_code]:bg-foreground/10 [&_code]:px-1 [&_code]:text-xs">
              <ReactMarkdown>{msg.content}</ReactMarkdown>
            </div>
          )}
        </div>

        <div className={`flex items-center gap-1 px-1 text-[10px] text-muted-foreground ${isUser ? "flex-row-reverse" : ""}`}>
          <Clock className="h-2.5 w-2.5" />
          {msg.ts?.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          {msg.isAction && (
            <span className="ml-1 flex items-center gap-1 rounded-full border border-green-500/20 bg-green-500/10 px-2 py-0.5 text-green-400">
              <CheckCircle2 className="h-2.5 w-2.5" /> Acao executada
            </span>
          )}
        </div>
      </div>
    </div>
  );
}