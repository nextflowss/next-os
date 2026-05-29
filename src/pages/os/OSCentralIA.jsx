// @ts-nocheck
import { useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import { Bot, CheckCircle2, ChevronRight, Clock, Loader2, Send, Sparkles, User } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { IA_SECURITY_PROMPT, IA_ACTIONS } from "@/lib/ia-security";
import { registrarAcaoIA } from "@/lib/registroIA";

// ── Carregar dados do sistema para contexto ─────────────────────────────────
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

// ── Serializar contexto para o prompt ───────────────────────────────────────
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
${ctx.clientes.map((c) => `- ${c.nome} | status: ${c.status} | responsável: ${c.responsavel_interno || "?"}`).join("\n")}

CONTRATOS ATIVOS (${ctx.contratos.filter((c) => c.status_contrato === "ativo").length}):
${ctx.contratos.map((c) => `- ${c.nome_contrato} | cliente: ${clienteMap[c.cliente_id] || "?"} | status: ${c.status_contrato} | valor: R$${c.valor_mensal || 0}`).join("\n")}

CICLOS MENSAIS (${ctx.ciclos.length}):
${ctx.ciclos.map((c) => `- ${c.nome_ciclo} | cliente: ${clienteMap[c.cliente_id] || "?"} | status: ${c.status_do_ciclo} | saúde: ${c.saude_do_ciclo} | ${c.percentual_do_ciclo || 0}% concluído`).join("\n")}

TAREFAS ATRASADAS (${tarefasAtrasadas.length}):
${tarefasAtrasadas.slice(0, 30).map((t) => `- ${t.titulo} | cliente: ${clienteMap[t.cliente_id] || "?"} | prazo: ${t.prazo} | prioridade: ${t.prioridade}`).join("\n")}

PEÇAS AGUARDANDO APROVAÇÃO (${pecasAprovacao.length}):
${pecasAprovacao.map((p) => `- ${p.nome_peca} | cliente: ${clienteMap[p.cliente_id] || "?"} | prazo: ${p.prazo || "?"}`).join("\n")}

COBRANÇAS ATRASADAS (${cobrancasAtrasadas.length}):
${cobrancasAtrasadas.map((f) => `- ${f.registro_financeiro} | cliente: ${clienteMap[f.cliente_id] || "?"} | vencimento: ${f.data_vencimento} | R$${f.total_previsto || 0}`).join("\n")}
`.trim();
}

// ── Prompt do sistema ────────────────────────────────────────────────────────
function buildSystemPrompt(ctx) {
  return `Você é o assistente operacional interno da Next, uma agência de marketing digital.
Seu papel é interpretar comandos em linguagem natural do gestor e ajudar com consultas, análises e sugestões.

${IA_SECURITY_PROMPT}

=== INSTRUÇÕES GERAIS ===
- Para consultas e análises (nível 1), responda diretamente em Markdown.
- Para ações de nível 2, descreva o que será feito e termine com "Confirmar? (sim/não)".
- Quando o usuário confirmar (sim/confirmar/ok), responda com ACTION_CONFIRMED:<chave_da_acao> na primeira linha.
- Para ações de nível 3, recuse educadamente e oriente a fazer manualmente.
- Use linguagem objetiva e direta, de gestor.

${buildSystemContext(ctx)}`;
}

const SUGESTOES = [
  "Listar tarefas atrasadas",
  "Resumir situação do cliente [nome]",
  "Analisar gargalos da operação",
  "Sugerir prioridades da semana",
  "Gerar ideias de conteúdo para [cliente]",
  "Quais clientes precisam de atenção?",
  "Cobranças em atraso",
];

export default function OSCentralIA() {
  const [messages, setMessages] = useState([
    {
      id: "welcome",
      role: "assistant",
      content: `Olá! Sou a Central IA da Next. Posso ajudar você a:\n\n- **Consultar** tarefas, clientes, ciclos e cobranças *(sem confirmação)*\n- **Analisar** gargalos e riscos operacionais *(sem confirmação)*\n- **Sugerir** prioridades e ideias de conteúdo *(sem confirmação)*\n- **Criar** ciclos, peças e tarefas *(requer confirmação + registro automático)*\n\n⚠️ Ações críticas como excluir dados, alterar valores de contrato ou marcar pagamentos **não estão disponíveis via IA**.\n\nDigite um comando abaixo ou escolha uma sugestão.`,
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
      const conversationText = newHistory.map((m) =>
        `${m.role === "user" ? "Usuário" : "Assistente"}: ${m.content}`
      ).join("\n\n");

      const response = await base44.integrations.Core.InvokeLLM({
        prompt: `${systemPrompt}\n\n=== CONVERSA ===\n${conversationText}\n\nAssistente:`,
        model: "claude_sonnet_4_6",
      });

      const responseText = typeof response === "string" ? response : JSON.stringify(response);

      // Detectar ação de nível 2 confirmada (formato: ACTION_CONFIRMED:<chave>)
      const actionMatch = responseText.match(/ACTION_CONFIRMED:(\w+)/);
      const isActionConfirmed = !!actionMatch;
      const confirmedActionKey = actionMatch?.[1] || null;
      const cleanContent = isActionConfirmed
        ? responseText.replace(/ACTION_CONFIRMED:\w+/, "").trim()
        : responseText;

      addMessage({
        role: "assistant",
        content: cleanContent,
        isAction: isActionConfirmed,
        actionKey: confirmedActionKey,
      });

      // Registrar automaticamente ações de nível 2 confirmadas no RegistroIA
      if (isActionConfirmed && confirmedActionKey) {
        const actionConfig = IA_ACTIONS[confirmedActionKey];
        let user = null;
        try { user = await base44.auth.me(); } catch (_) {}
        await registrarAcaoIA({
          tipo_acao: confirmedActionKey,
          origem: "ia",
          descricao: `[Central IA] ${actionConfig?.descricao || confirmedActionKey}`,
          entidade_afetada: actionConfig?.entidade || "",
          status: "executado",
          precisa_aprovacao: true,
          aprovado_por: user?.email || user?.full_name || "usuário",
          usuario_solicitante: user?.email || user?.full_name || "",
          observacoes: `Confirmado via Central IA. Comando original: "${userText}"`,
        });
      }

      setHistory([...newHistory, { role: "assistant", content: responseText }]);
    } catch (err) {
      addMessage({
        role: "assistant",
        content: `❌ Erro ao processar: ${err?.message || "tente novamente."}`,
        isError: true,
      });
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
    <div className="flex h-full flex-col" style={{ height: "calc(100vh - 88px)" }}>
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-next-pink/10">
            <Sparkles className="h-5 w-5 text-next-pink" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-foreground">Central IA</h1>
            <p className="text-xs text-muted-foreground">Assistente operacional interno · ações críticas bloqueadas · nível 2 requer confirmação</p>
          </div>
        </div>
        {ctxLoading && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando contexto...
          </div>
        )}
      </div>

      {/* Chat área */}
      <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card">
        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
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

        {/* Sugestões */}
        {messages.length <= 1 && (
          <div className="border-t border-border px-4 py-3">
            <p className="mb-2 text-xs text-muted-foreground">Sugestões de comandos:</p>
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

        {/* Input */}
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
          <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-muted-foreground">
            <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-green-400" /> Nível 1: livre</span>
            <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-yellow-400" /> Nível 2: requer confirmação + registro</span>
            <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-red-400" /> Nível 3: bloqueado</span>
          </div>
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

      <div className={`max-w-[80%] space-y-1 ${isUser ? "items-end" : "items-start"} flex flex-col`}>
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
            <div className="prose prose-sm max-w-none text-foreground
              [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-foreground [&_h2]:mt-3 [&_h2]:mb-1
              [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:text-foreground
              [&_p]:text-sm [&_p]:text-foreground/85 [&_p]:my-1
              [&_li]:text-sm [&_li]:text-foreground/85
              [&_ul]:pl-4 [&_ul]:my-1 [&_ul]:space-y-0.5
              [&_ol]:pl-4 [&_ol]:my-1 [&_ol]:space-y-0.5
              [&_strong]:text-foreground [&_strong]:font-semibold
              [&_code]:bg-foreground/10 [&_code]:px-1 [&_code]:rounded [&_code]:text-xs">
              <ReactMarkdown>{msg.content}</ReactMarkdown>
            </div>
          )}
        </div>

        <div className={`flex items-center gap-1 px-1 text-[10px] text-muted-foreground ${isUser ? "flex-row-reverse" : ""}`}>
          <Clock className="h-2.5 w-2.5" />
          {msg.ts?.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          {msg.isAction && (
            <span className="ml-1 flex items-center gap-1 rounded-full border border-green-500/20 bg-green-500/10 px-2 py-0.5 text-green-400">
              <CheckCircle2 className="h-2.5 w-2.5" /> Registrado no histórico
            </span>
          )}
        </div>
      </div>
    </div>
  );
}