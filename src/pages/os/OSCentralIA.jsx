// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { invokeNextosAI } from "@/services/ai/nextosAIClient";
import { useAuth } from "@/lib/AuthContext";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, Bot, CheckCircle2, ChevronRight, Clock,
  Copy, Download, Loader2, Menu, Send, Sparkles, User, X, XCircle,
} from "lucide-react";
import { AIMessageContent } from "@/components/os/AIMessageContent";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import { MobileChatDrawer } from "@/components/os/MobileChatDrawer";
import { AudioTranscriptionButton } from "@/components/os/AudioTranscriptionButton";
import {
  createNewConversa, downloadConversationText, getOrCreateConversa,
  loadMessages, makeConversationTitle, saveMessage, updateConversa,
} from "@/features/os/roteiros/conversaIAService";
import { exportRelatorioPDF } from "@/features/os/centralIA/exportRelatorioPDF";
import { normalizePecaStatusRecord } from "@/features/os/pecas/peca.schema";
import {
  executeAction, logActionToHistory, parseActionBlocks, buildActionResultMessage,
} from "@/features/os/centralIA/centralIAActions";
import { normalizeAIContent } from "@/services/ai/aiResponse";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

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

async function invalidateActionResults(queryClient, results) {
  const queryKeys = [["central-ia-context"]];
  for (const result of results) {
    if (result?.success !== false) queryKeys.push(...(ACTION_QUERY_KEYS[result?.entity] || []));
  }
  const uniqueKeys = [...new Map(queryKeys.map((key) => [JSON.stringify(key), key])).values()];
  await Promise.all(uniqueKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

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
      return { tarefas: tarefas.filter((item) => item.arquivado !== true), pecas: pecas.filter((item) => item.arquivado !== true).map(normalizePecaStatusRecord), ciclos: ciclos.filter((item) => item.arquivado !== true), clientes: clientes.filter((item) => item.arquivado !== true), contratos: contratos.filter((item) => item.arquivado !== true), financeiro: financeiro.filter((item) => item.arquivado !== true), catalogo: catalogo.filter((item) => item.arquivado !== true), conversas, memoriaMensagens };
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

CLIENTES (${ctx.clientes.length} total | ${ctx.clientes.filter((c) => c.status === "ativo").length} ativos):
${ctx.clientes.map((c) => `- [ID:${c.id}] ${c.nome} | status: ${c.status} | responsavel: ${c.responsavel_interno || "?"} | email: ${c.email || "?"} | whatsapp: ${c.telefone_whatsapp || "?"}`).join("\n")}

CONTRATOS (${ctx.contratos.length} total | ${ctx.contratos.filter((c) => c.status_contrato === "ativo").length} ativos):
${ctx.contratos.map((c) => `- [ID:${c.id}] ${c.nome_contrato} | clienteId: ${c.cliente_id} | cliente: ${clienteMap[c.cliente_id] || "?"} | status: ${c.status_contrato} | valor: R$${c.valor_mensal || 0} | inicio: ${c.data_inicio || "?"} | fim: ${c.data_fim || "?"}`).join("\n")}

CICLOS MENSAIS (${ctx.ciclos.length}):
${ctx.ciclos.map((c) => `- [ID:${c.id}] ${c.nome_ciclo} | clienteId: ${c.cliente_id} | cliente: ${clienteMap[c.cliente_id] || "?"} | status: ${c.status_do_ciclo} | saude: ${c.saude_do_ciclo} | ${c.percentual_do_ciclo || 0}% concluido`).join("\n")}

TAREFAS ATRASADAS (${tarefasAtrasadas.length}):
${tarefasAtrasadas.slice(0, 30).map((t) => `- [ID:${t.id}] ${t.titulo} | clienteId: ${t.cliente_id} | cliente: ${clienteMap[t.cliente_id] || "?"} | prazo: ${t.prazo} | prioridade: ${t.prioridade} | status: ${t.status}`).join("\n")}

PECAS AGUARDANDO APROVACAO (${pecasAprovacao.length}):
${pecasAprovacao.map((p) => `- [ID:${p.id}] ${p.nome_peca} | clienteId: ${p.cliente_id} | cliente: ${clienteMap[p.cliente_id] || "?"} | prazo: ${p.prazo || "?"}`).join("\n")}

COBRANCAS ATRASADAS (${cobrancasAtrasadas.length}):
${cobrancasAtrasadas.map((f) => `- [ID:${f.id}] ${f.registro_financeiro} | clienteId: ${f.cliente_id} | cliente: ${clienteMap[f.cliente_id] || "?"} | vencimento: ${f.data_vencimento} | R$${f.total_previsto || 0} | status: ${f.status_pagamento}`).join("\n")}

CATÁLOGO DE PRODUTOS (${ctx.catalogo?.length || 0} produtos):
${(ctx.catalogo || []).map((p) => `- [ID:${p.id}] ${p.nome_produto} | linha: ${p.linha || "?"} | tipo: ${p.tipo_contrato || "?"} | preço: ${p.faixa_preco_publica || p.preco_publico_resumo || (p.preco ? `R$${p.preco}` : "sob consulta")} | status: ${p.status}`).join("\n")}
`.trim();
}

function buildSystemPrompt(ctx) {
  return `Você é a Central IA da Next, uma agência de marketing digital.
Seu papel é atuar como assistente operacional REAL: consultar, analisar, criar, editar e excluir dados do sistema com segurança.

━━━ REGRA FUNDAMENTAL ━━━
VOCÊ NUNCA PODE DIZER "cadastrei", "criei", "atualizei", "apaguei" ou similar SEM ter emitido um bloco de ação e aguardado a execução real.
Se não emitir um bloco de ação, você está apenas gerando texto — e deve deixar isso CLARO ao usuário.

━━━ COMO EXECUTAR AÇÕES REAIS ━━━

Para criação/atualização imediata (sem risco), emita:
%%ACTION%%
{"operation":"create","entity":"NomeDaEntidade","data":{...campos}}
%%END_ACTION%%

Para operações sensíveis (exclusão, encerrar contrato, alterar valores, marcar pagamento), emita:
%%CONFIRM%%
{"operation":"delete","entity":"NomeDaEntidade","id":"ID_REAL","confirmMessage":"Descrição clara do que será feito","actionLabel":"Texto do botão"}
%%END_CONFIRM%%

Entidades graváveis disponíveis (use exatamente esses nomes):
- Cliente → campos principais: nome, status (lead/ativo/pausado/encerrado), email, telefone_whatsapp, instagram, cidade, responsavel_interno, observacoes
- Contrato → obrigatórios: nome_contrato, cliente_id | opcionais: status_contrato (proposta/ativo/pausado/encerrado), valor_mensal, data_inicio, data_fim, produto_catalogo_id, observacoes
- Financeiro → obrigatórios: registro_financeiro, cliente_id | opcionais: status_pagamento (pendente/pago/atrasado/cancelado), data_vencimento, total_previsto, valor_mensal, contrato_id
- Tarefa → obrigatórios: titulo | opcionais: cliente_id, ciclo_mensal_id, status (pendente/em_andamento/revisao/concluida/cancelada), prioridade (baixa/normal/alta/urgente), prazo, responsavel, tipo
- PecaConteudo → obrigatórios: nome_peca | opcionais: cliente_id, ciclo_mensal_id, status_da_peca (briefing/roteiro/producao/revisao_interna/aguardando_aprovacao/aprovado/publicado/cancelado), canal, tipo_de_peca
- Catalogo → obrigatórios: nome_produto | opcionais: linha, tipo_contrato, preco, status (ativo/inativo/interno/rascunho)
- Trabalho → obrigatórios: nome_do_trabalho | opcionais: cliente_id, categoria, resumo, visivel_no_site

CicloMensal está disponível somente para consulta na Central IA. Não emita blocos ACTION ou CONFIRM para criar, atualizar ou excluir ciclos; oriente o usuário a usar as telas de Contratos ou Ciclos.

━━━ REGRAS DE VINCULAÇÃO ━━━
- SEMPRE busque o cliente pelo nome no contexto antes de criar contratos ou tarefas.
- Use o ID REAL do cliente (formato: [ID:xxxx]) que aparece no contexto.
- Se encontrar múltiplos clientes parecidos → liste opções e pergunte qual usar ANTES de emitir o bloco.
- Se não encontrar o cliente → pergunte se deseja cadastrar ou criar avulso.

━━━ VALIDAÇÃO ANTES DE CRIAR ━━━
- Se faltarem dados obrigatórios → pergunte ANTES de emitir o bloco de ação.
- Exemplo: "Consigo criar o contrato, mas preciso saber: 1) data de início 2) valor mensal 3) duração."

━━━ QUANDO NÃO EXECUTAR AÇÃO ━━━
Se a resposta for apenas texto/análise/relatório, diga claramente:
"Preparei a análise, mas não realizei nenhuma alteração no banco."

━━━ CONFIRMAÇÕES OBRIGATÓRIAS (sempre usar %%CONFIRM%%) ━━━
- Qualquer exclusão de registro
- Alterar valor de contrato
- Encerrar contrato (status encerrado)
- Marcar cobrança como paga
- Inativar cliente

━━━ APRESENTAÇÃO DAS RESPOSTAS ━━━
- Responda sempre em Markdown válido e nunca retorne um envelope JSON com a resposta.
- Quando o usuário solicitar uma tabela, use uma tabela Markdown válida.
- Use tabelas para comparações, listas operacionais ou conjuntos com três ou mais registros quando isso melhorar a leitura.
- Antes de qualquer tabela, apresente uma conclusão curta.
- Formate datas, moedas, números e percentuais em pt-BR.
- Evite IDs técnicos em respostas normais. Mostre IDs apenas quando forem solicitados ou necessários para executar uma ação.
- Não crie tabela quando uma resposta curta ou uma lista simples for mais clara.
- Nunca coloque blocos %%ACTION%% ou %%CONFIRM%% dentro de tabelas. Preserve exatamente o formato desses blocos fora da tabela.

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
  content: "Olá! 👋 Sou a **Central IA** da Next.\n\nPosso ajudar você a:\n- **Consultar e analisar** tarefas, clientes, ciclos e cobranças\n- **Criar e editar** clientes, contratos, tarefas, peças de conteúdo e mais\n- **Gerar relatórios** em PDF\n- **Executar ações reais** no banco com confirmação de segurança\n\nDigite um comando ou escolha uma sugestão abaixo.",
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
  const queryClient = useQueryClient();
  const { user } = useAuth();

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
            setMessages(msgs.map((m) => {
              const content = m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo;
              return {
                id: m.id, role: m.role, content,
                ts: m.created_date ? new Date(m.created_date) : null,
                isReport: detectReport(content),
              };
            }));
            setMsgOrder(msgs.length);
          }
        } else {
          const conversa = await getOrCreateConversa(null, "central_ia");
          setConversaId(conversa.id);
          const msgs = await loadMessages(conversa.id);
          if (msgs.length > 0) {
            setMessages(msgs.map((m) => {
              const content = m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo;
              return {
                id: m.id, role: m.role, content,
                ts: m.created_date ? new Date(m.created_date) : null,
                isReport: detectReport(content),
              };
            }));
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
        .map((m) => `${m.role === "user" ? "Usuário" : "Assistente"}: ${m.role === "assistant" ? normalizeAIContent(m.content) : m.content}`)
        .join("\n\n");

      const response = await invokeNextosAI("central-ia", { prompt: `${systemPrompt}\n\n=== CONVERSA ===\n${historyLines}\n\nAssistente:` });

      const rawText = normalizeAIContent(response);
      const { cleanText, actions, confirms } = parseActionBlocks(rawText);

      // Execute immediate actions
      const executionResults = [];
      if (actions.length > 0) {
        for (const action of actions) {
          try {
            const result = await executeAction(action);
            executionResults.push(result);
            await logActionToHistory(action, result, user?.email);
          } catch (execErr) {
            executionResults.push({ success: false, operation: action.operation, entity: action.entity, error: execErr.message });
          }
        }
        await invalidateActionResults(queryClient, executionResults);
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
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);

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
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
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
      result = await executeAction(confirmAction);
      await logActionToHistory(confirmAction, result, user?.email);
      await invalidateActionResults(queryClient, [result]);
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
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendMessage(); }
  };

  const isFirstMessage = messages.length <= 1;

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card min-h-0">
      <div className="flex-1 overflow-y-auto space-y-4 p-3 sm:p-4">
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
            onDownloadPDF={() => exportRelatorioPDF(normalizeAIContent(msg.content), "Relatório Central IA")}
            onConfirm={(action) => handleConfirm(action, msg.id)}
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

      <div className="border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4">
        {messages.length > 1 && (
          <div className="mb-3 flex justify-end">
            <button type="button" onClick={handleDownloadConversation}
              className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground hover:opacity-80">
              <Download className="h-3.5 w-3.5" /> Baixar histórico
            </button>
          </div>
        )}
        <div className="flex items-end gap-2 sm:gap-3">
          <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={handleKey}
            placeholder="Digite um comando... (Enter para enviar)"
            rows={2} disabled={loading || ctxLoading}
            className="flex-1 resize-none rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none disabled:opacity-50" />
          <AudioTranscriptionButton disabled={loading || ctxLoading} onTranscribed={(text) => setInput((current) => current ? `${current} ${text}` : text)} />
          <button type="button" onClick={() => void sendMessage()} disabled={loading || ctxLoading || !input.trim()}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-next-pink text-white disabled:opacity-40 hover:bg-next-pink/90">
            <Send className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          Ações de criação/edição são executadas imediatamente. Exclusões e alterações sensíveis pedem confirmação.
        </p>
      </div>
    </div>
  );
}

// ─── Message bubble ───────────────────────────────────────────────────────────

function MessageBubble({ msg, onCopy, onDownloadPDF, copied, onConfirm }) {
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
            <AIMessageContent content={msg.content} />
          )}
        </div>

        {msg.executionResults && msg.executionResults.length > 0 && (
          <div className="mt-1 rounded-xl border border-border bg-card p-3 space-y-1 w-full">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Ações executadas no banco</p>
            {msg.executionResults.map((r, i) => (
              <div key={i} className={`flex items-center gap-2 text-xs ${r.success ? "text-green-400" : "text-red-400"}`}>
                {r.success ? <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" /> : <XCircle className="h-3.5 w-3.5 flex-shrink-0" />}
                <span>{r.success ? `${r.entity} ${r.operation === "create" ? "criado" : r.operation === "update" ? "atualizado" : "excluído"} (ID: ${r.id || "?"})` : `Falha em ${r.entity}: ${r.error}`}</span>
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
                  className="flex items-center gap-1.5 rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/20 transition-colors">
                  {confirm.actionLabel || "Confirmar ação"}
                </button>
              </div>
            ))}
          </div>
        )}

        {!isUser && (
          <div className="flex items-center gap-1.5 px-1">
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
  const [activeConversaId, setActiveConversaId] = useState(null);
  const [chatKey, setChatKey] = useState(0);
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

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
    setMobileSidebarOpen(false);
  };

  const handleNewChat = async () => {
    const nova = await createNewConversa("central_ia");
    setActiveConversaId(nova.id);
    setChatKey((k) => k + 1);
    setSidebarRefresh((r) => r + 1);
  };

  return (
    <div className="flex flex-col" style={{ height: "calc(100vh - 96px)" }}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setMobileSidebarOpen(true)}
            className="rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground md:hidden"
            title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}>
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => setSidebarOpen((v) => !v)} className="hidden rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground md:flex" title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}>
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => void handleNewChat()} className="rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white md:hidden">Novo chat</button>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-next-pink/10">
            <Sparkles className="h-5 w-5 text-next-pink" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-foreground">Central IA</h1>
            <p className="text-xs text-muted-foreground">Assistente operacional · ações reais no banco · relatórios em PDF</p>
          </div>
        </div>
        {ctxLoading && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando contexto...
          </div>
        )}
      </div>

      <div className="flex flex-1 gap-4 min-h-0 overflow-hidden">
        {sidebarOpen && (
          <div className="hidden md:block">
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
          ctx={ctx}
          ctxLoading={ctxLoading}
        />
      </div>
      <MobileChatDrawer open={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)}>
        <ConversasSidebar activeConversaId={activeConversaId} onSelect={handleSelectConversa} onNewChat={handleNewChat} refresh={sidebarRefresh} tipo="central_ia" />
      </MobileChatDrawer>
    </div>
  );
}
