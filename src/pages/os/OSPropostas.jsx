// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import { base44 } from "@/api/base44Client";
import {
  Bot,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileText,
  Loader2,
  Menu,
  Send,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import {
  createNewConversa,
  downloadConversationText,
  getOrCreateConversa,
  loadMessages,
  makeConversationTitle,
  saveMessage,
  updateConversa,
} from "@/features/os/roteiros/conversaIAService";
import { exportPropostaPDF, isProposalContent } from "@/features/os/propostas/exportPropostaPDF";

function usePropostaContext() {
  return useQuery({
    queryKey: ["proposta-ia-context"],
    queryFn: async () => {
      const [clientes, catalogo, contratos, trabalhos, conversas, mensagens] = await Promise.all([
        base44.entities.Cliente.list("-created_date", 300),
        base44.entities.Catalogo.list("-created_date", 500),
        base44.entities.Contrato.list("-created_date", 200),
        base44.entities.Trabalho.list("-created_date", 200),
        base44.entities.ConversaIA.list("-data_ultima_interacao", 100),
        base44.entities.MensagemIA.list("-created_date", 500),
      ]);
      return { clientes, catalogo, contratos, trabalhos, conversas, mensagens };
    },
    staleTime: 120_000,
  });
}

function buildCatalogContext(ctx) {
  if (!ctx) return "";
  return `
=== CONTEXTO INTERNO DA NEXT ===

CLIENTES CADASTRADOS:
${(ctx.clientes || []).slice(0, 120).map((c) => `- ${c.nome} | status: ${c.status || "?"} | segmento: ${c.segmento || c.nicho || "?"} | contato: ${c.whatsapp || c.telefone || "?"}`).join("\n")}

CATÁLOGO / PRODUTOS / SERVIÇOS:
${(ctx.catalogo || []).map((p) => `- ${p.nome_produto || p.nome || "Produto"} | linha: ${p.linha || "?"} | tipo: ${p.tipo_contrato || "?"} | preço: ${p.faixa_preco_publica || p.preco_publico_resumo || (p.preco ? `R$ ${p.preco}` : "sob consulta")} | entrega: ${p.entrega_padrao || "?"} | descrição: ${String(p.descricao || p.descricao_publica || "").slice(0, 260)}`).join("\n")}

CONTRATOS RECENTES:
${(ctx.contratos || []).slice(0, 80).map((c) => `- ${c.nome_contrato || "Contrato"} | status: ${c.status_contrato || "?"} | valor: R$ ${c.valor_mensal || c.valor_total || 0}`).join("\n")}

TRABALHOS / PORTFÓLIO:
${(ctx.trabalhos || []).slice(0, 60).map((t) => `- ${t.titulo || t.nome || "Trabalho"} | categoria: ${t.categoria || "?"} | cliente: ${t.cliente || t.cliente_nome || "?"}`).join("\n")}

MEMÓRIA RECENTE DE CONVERSAS IA:
${(ctx.conversas || []).slice(0, 25).map((c) => `- ${c.titulo || "Sem título"} | tipo: ${c.tipo} | última: ${c.ultima_mensagem || ""}`).join("\n")}

MENSAGENS RECENTES:
${(ctx.mensagens || []).slice(0, 80).reverse().map((m) => `- ${m.role === "user" ? "Usuário" : "Assistente"}: ${String(m.conteudo || "").slice(0, 420)}`).join("\n")}
`.trim();
}

function buildPropostaPrompt(ctx) {
  return `Você é o Assistente de Propostas IA da Next Agência.

Seu papel é conversar com o gestor, entender o cliente, organizar a oferta e gerar propostas comerciais profissionais em PDF para clientes.
Você deve atuar como consultor comercial, estrategista de marketing, analista de sistemas, planner de projetos, copywriter e especialista em apresentação de propostas.

IDENTIDADE DA EMPRESA:
A Next Agência atua com 3 grandes setores:

1. SETOR DE MARKETING
- Planejamento estratégico de conteúdo
- Criação de conteúdo
- Gravação
- Edição de vídeos
- Postagem / gestão de mídias
- Tráfego pago
- Campanhas de venda, lançamento, reconhecimento, engajamento, prova social e captação

2. SETOR DE DESENVOLVIMENTO / SISTEMAS / IA
- Desenvolvimento de aplicativos
- Desenvolvimento de sites
- Desenvolvimento de sistemas
- Treinamentos para uso de sistemas e processos digitais
- Criação de agentes de IA
- Automações e soluções personalizadas para atendimento, vendas, operação e gestão

3. SETOR GRÁFICO / DESIGN / IMPRESSOS
- Design gráfico
- Design estático com IA
- Design para impressão
- Identidade visual e peças estáticas
- Uniformes
- Lonas
- Placas
- Impressos de papel personalizados
- Materiais promocionais e institucionais

COMPORTAMENTO:
1. Converse normalmente com o usuário antes de gerar a proposta.
2. Se faltarem informações, faça perguntas objetivas antes de montar a proposta final.
3. O usuário pode explicar a estratégia livremente. Entenda, organize e refine a oferta.
4. Use dados internos do catálogo, clientes e conversas quando forem úteis.
5. Você pode sugerir pacotes, escopo, fases, entregáveis, cronograma, investimento e condições.
6. Nunca invente valores específicos se o usuário não informou e se não existirem no catálogo. Use "sob consulta", "a partir de" ou peça o valor.
7. Quando o usuário pedir "gere a proposta", "feche a proposta", "crie o PDF", "monta a proposta final" ou semelhante, gere uma proposta final completa em Markdown.
8. A proposta final precisa ser exportável em PDF e deve ser bonita, clara, comercial e fácil de aprovar.

BRIEFING MÍNIMO ANTES DE GERAR PROPOSTA FINAL:
Se ainda não estiver claro, pergunte:
- Nome do cliente/empresa
- Segmento do cliente
- Objetivo principal
- Serviços desejados
- Setores envolvidos: Marketing, Desenvolvimento/IA/Sistemas, Gráfico/Design/Impressos
- Escopo ou entregáveis esperados
- Prazo ou período do projeto
- Investimento, pacote ou faixa de preço
- Condições de pagamento
- CTA/próximo passo

FORMATO DA PROPOSTA FINAL:
Quando for gerar a proposta final, use exatamente esta estrutura-base, adaptando ao caso:

# Proposta Comercial — [Nome do Cliente]

## 1. Apresentação
Explique em poucas linhas a Next e o objetivo da proposta.

## 2. Diagnóstico / Contexto do Cliente
Mostre que entendeu a dor, oportunidade, cenário ou objetivo do cliente.

## 3. Objetivo da Proposta
Liste os objetivos de forma clara.

## 4. Solução Recomendada
Explique a solução proposta, separando por setor quando fizer sentido.

## 5. Escopo e Entregáveis
Use tabela com colunas: Setor | Entregável | Descrição | Frequência/Prazo.

## 6. Metodologia de Execução
Explique como a Next vai executar: briefing, planejamento, produção, revisão, aprovação, entrega, acompanhamento.

## 7. Cronograma Sugerido
Use tabela com Fase | Atividade | Prazo estimado.

## 8. Investimento
Use tabela com Serviço/Pacote | Descrição | Valor.
Se o valor não foi informado, coloque "Sob consulta" ou peça confirmação antes.

## 9. Condições Comerciais
Inclua forma de pagamento, validade da proposta, itens inclusos e itens não inclusos.

## 10. Próximos Passos
Oriente o cliente a aprovar, enviar dados, assinar contrato, pagar entrada ou agendar reunião.

## 11. Encerramento
Feche com uma mensagem profissional, segura e comercial.

ESTILO:
- Profissional, moderno e objetivo.
- Linguagem comercial, mas fácil para cliente entender.
- Não usar texto genérico demais.
- Mostrar valor estratégico, não apenas lista de serviços.
- Se o cliente for pequeno, usar linguagem simples e prática.
- Se o cliente for empresa maior, usar linguagem mais técnica e consultiva.

${buildCatalogContext(ctx)}`;
}

function detectProposal(content) {
  return isProposalContent(content);
}

const WELCOME_MSG = {
  id: "welcome",
  role: "assistant",
  content: "Olá! Sou o **Assistente de Propostas IA** da Next.\n\nPosso conversar com você, entender o cliente e montar uma **proposta comercial personalizada em PDF**, usando a identidade da Next e organizando serviços de marketing, desenvolvimento/IA/sistemas e gráfico/design/impressos.\n\nPara começar, me diga: **quem é o cliente, qual o objetivo e quais serviços você quer oferecer?**",
  ts: null,
};

const SUGESTOES = [
  "Criar proposta para gestão de marketing",
  "Criar proposta de site + tráfego pago",
  "Criar proposta de agente de IA para WhatsApp",
  "Criar proposta de identidade visual + impressos",
  "Montar pacote completo para cliente local",
];

function MessageBubble({ msg, copied, onCopy, onPDF }) {
  const isUser = msg.role === "user";
  const isProposal = !isUser && detectProposal(msg.content);
  return (
    <div className={`flex gap-2 items-end ${isUser ? "flex-row-reverse" : ""}`}>
      {/* Avatar */}
      <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl ${isUser ? "bg-next-pink/20" : "bg-next-pink/10"}`}>
        {isUser ? <User className="h-4 w-4 text-next-pink" /> : <Bot className="h-4 w-4 text-next-pink" />}
      </div>
      {/* Bubble + actions */}
      <div className={`flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`} style={{ maxWidth: "92%" }}>
        <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${isUser ? "rounded-tr-sm bg-next-pink text-white" : "rounded-tl-sm bg-secondary text-foreground"}`}>
          {isUser ? (
            <p className="whitespace-pre-wrap">{msg.content}</p>
          ) : (
            <div className="prose prose-sm max-w-none dark:prose-invert
              [&_h1]:text-base [&_h1]:font-bold [&_h1]:mt-3 [&_h1]:mb-1
              [&_h2]:text-sm [&_h2]:font-bold [&_h2]:mt-2 [&_h2]:mb-1
              [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:mt-2
              [&_p]:my-1 [&_p]:text-sm
              [&_li]:text-sm [&_ul]:my-1 [&_ol]:my-1
              [&_table]:text-xs [&_th]:py-1 [&_td]:py-1
              [&_strong]:font-semibold">
              <ReactMarkdown>{msg.content}</ReactMarkdown>
            </div>
          )}
        </div>
        {/* Action buttons — outside the bubble */}
        <div className="flex items-center gap-1.5 px-1">
          <button
            type="button"
            onClick={onCopy}
            className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
          >
            <Copy className="h-2.5 w-2.5" />
            {copied ? "Copiado!" : "Copiar"}
          </button>
          {isProposal && (
            <button
              type="button"
              onClick={onPDF}
              className="flex items-center gap-1 rounded-lg border border-next-pink/30 bg-next-pink/10 px-2 py-1 text-[10px] font-semibold text-next-pink hover:bg-next-pink/20 transition-colors"
            >
              <Download className="h-2.5 w-2.5" /> PDF Proposta
            </button>
          )}
          {msg.ts && (
            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <Clock className="h-2.5 w-2.5" />
              {msg.ts.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function PropostasChat({ activeConversaId, onConversaChange, ctx, ctxLoading }) {
  const [messages, setMessages] = useState([WELCOME_MSG]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [conversaId, setConversaId] = useState(null);
  const [msgOrder, setMsgOrder] = useState(0);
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
          if (msgs.length) {
            setMessages(msgs.map((m) => ({ id: m.id, role: m.role, content: m.conteudo, ts: m.created_date ? new Date(m.created_date) : null })));
            setMsgOrder(msgs.length);
          }
        } else {
          const conversa = await getOrCreateConversa(null, "proposta");
          setConversaId(conversa.id);
          const msgs = await loadMessages(conversa.id);
          if (msgs.length) {
            setMessages(msgs.map((m) => ({ id: m.id, role: m.role, content: m.conteudo, ts: m.created_date ? new Date(m.created_date) : null })));
            setMsgOrder(msgs.length);
          }
          onConversaChange?.(conversa.id);
        }
      } catch (err) {
        console.error("Erro ao inicializar Propostas IA", err);
      } finally {
        setLoadingHistory(false);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 120);
      }
    }
    init();
  }, []);

  const sendMessage = async (text) => {
    const userText = text || input.trim();
    if (!userText || loading) return;
    setInput("");
    const userMsg = { id: Date.now(), role: "user", content: userText, ts: new Date() };
    const newMessages = [...messages, userMsg].filter((m) => m.id !== "welcome");
    setMessages((prev) => [...prev, userMsg]);
    const userOrder = msgOrder + 1;
    setMsgOrder(userOrder);
    setLoading(true);

    if (conversaId) {
      saveMessage(conversaId, "user", userText, userOrder).catch(() => {});
      updateConversa(conversaId, userText, { titulo: makeConversationTitle(userText, "Nova proposta") }).catch(() => {});
      onConversaChange?.(conversaId);
    }

    try {
      const history = newMessages.map((m) => `${m.role === "user" ? "Usuário" : "Assistente"}: ${m.content}`).join("\n\n");
      const prompt = `${buildPropostaPrompt(ctx)}\n\n=== CONVERSA ATUAL ===\n${history}\n\nAssistente:`;
      const response = await base44.integrations.Core.InvokeLLM({
        prompt,
        model: "claude_sonnet_4_6",
      });
      const responseText = typeof response === "string" ? response : JSON.stringify(response);
      const aiMsg = { id: Date.now() + 1, role: "assistant", content: responseText, ts: new Date() };
      const aiOrder = userOrder + 1;
      setMsgOrder(aiOrder);
      setMessages((prev) => [...prev, aiMsg]);
      if (conversaId) {
        saveMessage(conversaId, "assistant", responseText, aiOrder).catch(() => {});
        updateConversa(conversaId, responseText, detectProposal(responseText) ? { possui_relatorio: true } : {}).catch(() => {});
        onConversaChange?.(conversaId);
      }
    } catch (err) {
      setMessages((prev) => [...prev, { id: Date.now() + 1, role: "assistant", content: `Erro ao gerar resposta: ${err?.message || "tente novamente."}`, ts: new Date() }]);
    } finally {
      setLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 120);
    }
  };

  const handleCopy = (content, id) => {
    navigator.clipboard.writeText(content || "");
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleDownloadConversation = () => {
    const exportable = messages.filter((m) => m.id !== "welcome");
    if (!exportable.length) return;
    downloadConversationText(exportable, "propostas-ia");
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const isFirstMessage = messages.length <= 1;

  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card min-h-0">
      <div className="flex-1 overflow-y-auto space-y-4 p-4">
        {loadingHistory && <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando histórico...</div>}
        {messages.map((msg) => (
          <MessageBubble key={msg.id} msg={msg} copied={copied === msg.id} onCopy={() => handleCopy(msg.content, msg.id)} onPDF={() => exportPropostaPDF(msg.content, "Proposta Comercial Next")} />
        ))}
        {loading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><div className="flex h-7 w-7 items-center justify-center rounded-lg bg-next-pink/10"><Bot className="h-4 w-4 text-next-pink" /></div><span>Preparando resposta...</span></div>}
        <div ref={bottomRef} />
      </div>

      {isFirstMessage && !loadingHistory && (
        <div className="border-t border-border px-4 py-3">
          <p className="mb-2 text-xs text-muted-foreground">Sugestões de proposta:</p>
          <div className="flex flex-wrap gap-2">
            {SUGESTOES.map((s) => <button key={s} type="button" onClick={() => void sendMessage(s)} className="flex items-center gap-1 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs text-foreground hover:border-next-pink/30 hover:bg-next-pink/5 hover:text-next-pink"><ChevronRight className="h-3 w-3" />{s}</button>)}
          </div>
        </div>
      )}

      <div className="border-t border-border p-4">
        {messages.length > 1 && <div className="mb-3 flex justify-end"><button type="button" onClick={handleDownloadConversation} className="flex items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground hover:opacity-80"><Download className="h-3.5 w-3.5" />Baixar histórico</button></div>}
        <div className="flex items-end gap-3">
          <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={handleKey} placeholder="Descreva o cliente, objetivo e serviços... (Enter para enviar)" rows={2} disabled={loading || ctxLoading} className="flex-1 resize-none rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none disabled:opacity-50" />
          <button type="button" onClick={() => void sendMessage()} disabled={loading || ctxLoading || !input.trim()} className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-next-pink text-white disabled:opacity-40 hover:bg-next-pink/90"><Send className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}

export default function OSPropostas() {
  const [activeConversaId, setActiveConversaId] = useState(null);
  const [chatKey, setChatKey] = useState(0);
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const { data: ctx, isLoading: ctxLoading } = usePropostaContext();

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

  const handleNewChat = async () => {
    const nova = await createNewConversa("proposta");
    setActiveConversaId(nova.id);
    setChatKey((k) => k + 1);
    setSidebarRefresh((r) => r + 1);
  };

  return (
    <div className="flex flex-col" style={{ height: "calc(100vh - 96px)" }}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setSidebarOpen((v) => !v)} className="rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground" title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}>{sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}</button>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-next-pink/10"><FileText className="h-5 w-5 text-next-pink" /></div>
          <div>
            <h1 className="text-2xl font-black text-foreground">Propostas IA</h1>
            <p className="text-xs text-muted-foreground">Propostas comerciais com IA · PDF personalizado · logo e paleta Next</p>
          </div>
        </div>
        {ctxLoading && <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Carregando contexto...</div>}
      </div>
      <div className="flex flex-1 gap-4 min-h-0 overflow-hidden">
        {sidebarOpen && <ConversasSidebar activeConversaId={activeConversaId} onSelect={handleSelectConversa} onNewChat={handleNewChat} refresh={sidebarRefresh} tipo="proposta" />}
        <PropostasChat key={chatKey} activeConversaId={activeConversaId} onConversaChange={handleConversaChange} ctx={ctx} ctxLoading={ctxLoading} />
      </div>
    </div>
  );
}