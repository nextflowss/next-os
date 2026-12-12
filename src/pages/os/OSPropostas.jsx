// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { authorizedDataService } from "@/services/access/access.service";
import { invokeNextosAI } from "@/services/ai/nextosAIClient";
import { normalizeAIContent } from "@/services/ai/aiResponse";
import { AIMessageContent } from "@/components/os/AIMessageContent";
import {
  ChevronRight, Clock, Copy, Download,
  Loader2, Menu, Pencil, Plus, Save, Send, X,
} from "lucide-react";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import { MobileChatDrawer } from "@/components/os/MobileChatDrawer";
import { AudioTranscriptionButton } from "@/components/os/AudioTranscriptionButton";
import { useAutoResizeChatTextarea } from "@/hooks/useAutoResizeChatTextarea";
import {
  associateConversaContext, createNewConversa, downloadConversationText, ensureProposalCode, getConversaById,
  loadMessages, makeConversationTitle, saveMessage, updateConversa,
} from "@/features/os/roteiros/conversaIAService";
import {
  exportPropostaPDF,
  formatProposalCompanyLabel,
  hasCompleteProposalCompanyIdentity,
  isProposalContent,
} from "@/features/os/propostas/exportPropostaPDF";
import { safeErrorLog } from "@/lib/safe-error";
import { aiHistoryKey, fetchAICached, getAISessionScope, getCachedAIMessages, getCachedAIConversation, getCachedAIValue, cacheAIValue } from "@/features/os/roteiros/aiHistoryCache";
import useRoteiroDesktopViewport from "@/features/os/roteiros/useRoteiroDesktopViewport";

// ─── Data fetching ────────────────────────────────────────────────────────────

function usePropostaContext() {
  const scope = getAISessionScope();
  return useQuery({
    queryKey: aiHistoryKey("context", "proposta", scope) || ["nextos-ai-history", "unauthorized"],
    enabled: Boolean(scope),
    queryFn: async () => {
      const [data, companyIdentity] = await Promise.all([
        authorizedDataService.listResources(["Cliente", "Catalogo"]),
        authorizedDataService.getProposalCompanyIdentity(),
      ]);
      const clientes = data.Cliente || [];
      const catalogo = data.Catalogo || [];
      return {
        clientes,
        catalogo: catalogo.filter((item) => item.arquivado !== true && item.tipo_item !== "produto"),
        contratos: [],
        companyIdentity,
      };
    },
    staleTime: 120_000,
  });
}

// ─── Flexible client search ───────────────────────────────────────────────────

function normalizeStr(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function editDistance(a = "", b = "") {
  const left = normalizeStr(a);
  const right = normalizeStr(b);
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;
  const previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1),
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length];
}

function scoreCliente(c, queryWords) {
  const nome = normalizeStr(c.nome);
  const nomeWords = nome.split(/\s+/).filter(Boolean);
  const searchableFields = [
    c.nome, c.nome_fantasia, c.razao_social, c.email,
    c.telefone_whatsapp, c.instagram, c.site, c.cidade, c.responsavel_interno,
  ].map(normalizeStr).filter(Boolean);

  let score = 0;
  for (const w of queryWords) {
    if (w.length < 2) continue;
    if (nome === w) score += 20;
    if (nomeWords[0] === w) score += 14;
    if (nomeWords.includes(w)) score += 10;
    if (nome.startsWith(`${w} `)) score += 8;
    if (w.length >= 5 && nomeWords.some((part) => editDistance(part, w) <= 1)) score += 7;
    if (searchableFields.some((field) => field.includes(w))) score += 2;
  }
  return score;
}

function searchClientesFlexivel(query, clientes) {
  if (!query || !clientes || !clientes.length) return [];
  const queryWords = normalizeStr(query).split(/\s+/).filter((w) => w.length >= 2);
  if (!queryWords.length) return [];
  return clientes
    .map((c) => ({ c, s: scoreCliente(c, queryWords) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || normalizeStr(a.c.nome).localeCompare(normalizeStr(b.c.nome), "pt-BR"))
    .slice(0, 10)
    .map((x) => x.c);
}

async function searchClientesNaBase(query, fallbackClientes = []) {
  let clientes = fallbackClientes;
  try {
    const atuais = await authorizedDataService.listResource("Cliente", "nome");
    if (Array.isArray(atuais)) clientes = atuais;
  } catch (error) {
    console.warn("Busca atualizada de clientes indisponível; usando cache local.", safeErrorLog(error, "Busca de clientes indisponivel."));
  }
  return searchClientesFlexivel(query, clientes || []);
}

function formatClienteBlock(c) {
  return [
    `Nome: ${c.nome || "-"}`,
    c.nome_fantasia && `Nome fantasia / empresa: ${c.nome_fantasia}`,
    c.razao_social && `Razão social: ${c.razao_social}`,
    `Status: ${c.status || "-"}`,
    (c.segmento || c.nicho) && `Segmento/nicho: ${c.segmento || c.nicho}`,
    c.telefone_whatsapp && `WhatsApp: ${c.telefone_whatsapp}`,
    c.email && `E-mail: ${c.email}`,
    c.instagram && `Instagram: ${c.instagram}`,
    c.site && `Site: ${c.site}`,
    c.cidade && `Cidade: ${c.cidade}`,
    c.necessidade_principal && `Necessidade principal: ${c.necessidade_principal}`,
    c.faturamento_mensal && `Faturamento mensal: ${c.faturamento_mensal}`,
    c.investe_em_marketing && `Investe em marketing: ${c.investe_em_marketing}`,
    c.observacoes && `Observações: ${c.observacoes}`,
    c.origem && `Origem: ${c.origem}`,
  ].filter(Boolean).join("\n  ");
}

// ─── Prompt building ──────────────────────────────────────────────────────────

function buildCatalogContext(ctx) {
  if (!ctx) return "";
  return `=== CATÁLOGO DE SERVIÇOS DA NEXT ===
${(ctx.catalogo || []).map((p) =>
  `- ${p.nome_produto || p.nome || "Produto"} | linha: ${p.linha || "?"} | tipo: ${p.tipo_contrato || "?"} | preço: ${p.faixa_preco_publica || p.preco_publico_resumo || (p.preco ? `R$ ${p.preco}` : "sob consulta")} | entrega: ${p.entrega_padrao || "?"}`
).join("\n")}`;
}

function buildPropostaPrompt(ctx, searchContext) {
  const catalogCtx = buildCatalogContext(ctx);
  const companyLabel = formatProposalCompanyLabel(ctx?.companyIdentity);
  const searchSection = searchContext
    ? `\n\n${searchContext}`
    : "";

  return `Você é o Assistente de Propostas IA da Next. Atue como consultor comercial, estrategista de crescimento e copywriter especialista em propostas.

IDENTIFICAÇÃO JURÍDICA DA NEXT:
- ${companyLabel}

FLUXO OBRIGATÓRIO — SIGA EXATAMENTE:
1. Sua PRIMEIRA pergunta deve ser APENAS: "Qual é o nome do cliente ou lead para quem vamos criar a proposta?"
2. Quando o usuário informar o nome, o sistema frontend realiza busca na base de dados e injeta o resultado abaixo.
3. SEMPRE use o resultado da busca. NUNCA diga que o cliente não está na base se o resultado mostrar registros.
4. Se encontrou 1 cliente: apresente-o como opção numerada (1), mostre Nome, Empresa, Segmento e Status e peça confirmação: "É este cliente?". Só depois da confirmação use os demais dados e pergunte SOMENTE o que falta.
5. Se encontrou vários: liste as opções numeradas e peça ao usuário escolher.
6. Se não encontrou: ofereça (1) Cadastrar agora, (2) Criar avulsa sem vínculo, (3) Buscar por outro termo.
7. Use dados do cadastro (Instagram, site, segmento, observações) para personalizar a proposta.
8. Pergunte APENAS o que realmente falta — não faça briefing genérico se já tiver dados.

PRINCÍPIO ESTRATÉGICO DE POSICIONAMENTO — OBRIGATÓRIO:
- Não trate posicionamento como slogan, identidade visual ou uma lista de serviços. Posicionamento é o espaço específico que a empresa precisa ocupar na mente do público.
- Antes de recomendar qualquer solução, determine internamente cinco pontos: (1) em qual categoria/mercado o cliente será percebido; (2) qual associação principal queremos que o público faça com a marca; (3) quais alternativas o público compara na hora de escolher; (4) qual diferencial factual sustenta essa posição; (5) qual prova torna a promessa crível.
- Resuma o norte estratégico mentalmente nesta lógica: "Quando o público pensar em [necessidade/categoria], queremos que associe [marca] a [ideia simples e relevante]".
- Escolha UMA ideia principal para a marca ocupar. Não tente posicionar a empresa como melhor em tudo, mais completa em tudo ou especialista em tudo ao mesmo tempo.
- Se a categoria já estiver muito ocupada, procure um recorte mais específico, útil e defensável em que a marca possa ser percebida como referência. Não invente liderança, pioneirismo, exclusividade ou superioridade sem evidência.
- Considere como concorrência não apenas empresas semelhantes, mas também alternativas reais do comprador: fazer sozinho, adiar, contratar freelancer, escolher preço, usar outra solução ou não fazer nada.
- Se faltar uma informação realmente decisiva para definir o posicionamento, faça no máximo UMA pergunta objetiva, por exemplo: "Qual é o principal motivo para o público escolher essa empresa em vez das alternativas?". Se os dados disponíveis já permitirem inferir um caminho responsável, avance sem criar um briefing longo.
- Toda recomendação de serviço deve explicar como ajuda a construir, provar, repetir ou converter esse posicionamento. Não entregue um catálogo de serviços desconectados.
- A comunicação proposta deve repetir associações consistentes ao longo do tempo. Varie campanhas e formatos, mas preserve a ideia central que a marca quer possuir.
- Não ataque concorrentes nem invente comparações. Só use concorrente nominal quando o usuário fornecer informação factual e isso for necessário.

SETORES DA NEXT:
1. MARKETING: planejamento, conteúdo, roteiros, gravação, edição, postagem, gestão de redes, tráfego pago, Meta Ads, criativos, calendário editorial, funil, captação WhatsApp, métricas.
2. DESENVOLVIMENTO / IA / SISTEMAS: sites, landing pages, sistemas, apps, automações, agentes de IA, WhatsApp bot, CRM, formulários, treinamento, consultoria de processos.
3. GRÁFICO / DESIGN / IMPRESSOS: design gráfico, IA visual, identidade visual, panfletos, cartões, folders, banners, lonas, placas, fachadas, uniformes, adesivos, impressos, mockups.

REGRAS:
- Nunca invente valores. Use "sob consulta" ou "a partir de" quando não souber.
- Responda sempre em Markdown válido e nunca retorne um envelope JSON com a resposta.
- Quando o usuário solicitar uma tabela, use uma tabela Markdown válida.
- Use tabelas para comparações, listas operacionais ou conjuntos com três ou mais registros quando isso melhorar a leitura.
- Antes de qualquer tabela, apresente uma conclusão curta.
- Formate datas, moedas, números e percentuais em pt-BR.
- Evite IDs técnicos em respostas normais. Mostre IDs apenas quando forem solicitados ou necessários para uma ação.
- Não crie tabela quando uma resposta curta ou uma lista simples for mais clara.
- Quando o usuário pedir a proposta final, gere SOMENTE a proposta final em Markdown. Não coloque frases antes como "Perfeito, vou gerar agora" e não coloque frases depois como "proposta gerada com sucesso" ou "deseja ajustar?".
- A proposta final deve ser limpa, comercial, pronta para PDF e sem conversa adicional.
- Inclua a identificação jurídica acima nas condições/rodapé quando fizer sentido.
- Quando o usuário pedir a proposta final, gere em Markdown completo com a estrutura abaixo.

FORMATO DA PROPOSTA FINAL:
# Proposta Comercial — [Nome do Cliente]
## 1. Apresentação
## 2. Diagnóstico / Contexto do Cliente
### Posicionamento recomendado
Inclua de forma curta e comercial: o espaço que a marca deve buscar ocupar na mente do público, a associação principal que deve repetir, o diferencial/prova que sustenta essa posição e a implicação prática para a comunicação. Evite jargão e não invente liderança ou vantagem sem evidência.
## 3. Objetivo da Proposta
## 4. Solução Recomendada
## 5. Escopo e Entregáveis
(tabela: Setor | Entregável | Descrição | Frequência/Prazo)
## 6. Metodologia de Execução
## 7. Cronograma Sugerido
(tabela: Fase | Atividade | Prazo)
## 8. Investimento
(tabela: Serviço/Pacote | Descrição | Valor)
## 9. Condições Comerciais
## 10. Próximos Passos
## 11. Encerramento

RODAPÉ OBRIGATÓRIO DA PROPOSTA:
${companyLabel} | Proposta válida por 15 dias, salvo negociação diferente.
${searchSection}

${catalogCtx}`;
}

function detectProposal(content) {
  return isProposalContent(content);
}

// ─── Constants ────────────────────────────────────────────────────────────────

const WELCOME_MSG = {
  id: "welcome",
  role: "assistant",
  content: "Vamos montar a proposta.\n\n**Qual é o nome do cliente ou lead?**",
  ts: null,
};

// ─── MessageBubble ────────────────────────────────────────────────────────────

function MessageBubble({ msg, copied, onCopy, onEdit, onPDF }) {
  const isUser = msg.role === "user";
  const isProposal = !isUser && detectProposal(msg.content);

  return (
    <div className={`os-ai-message-row flex min-w-0 ${isUser ? "os-ai-message-row--user justify-end" : "os-ai-message-row--assistant justify-start"}`}>
      <div className={`os-ai-message-stack flex min-w-0 flex-col gap-1 ${isUser ? "max-w-[86%] items-end" : "w-full max-w-full items-start"}`}>
        <div className={`os-ai-message text-sm ${isUser
          ? "os-ai-message--user rounded-[1.35rem] bg-foreground/[0.07] px-4 py-2.5 leading-5 text-foreground"
          : "os-ai-message--assistant w-full px-1 py-0.5 text-foreground"}`}>
          {isUser ? (
            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
          ) : (
            <AIMessageContent content={msg.content} />
          )}
        </div>
        <div className="os-ai-action-strip flex min-w-0 flex-wrap items-center gap-1 px-1">
          {!isUser && (
            <button type="button" onClick={onCopy}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground">
              <Copy className="h-2.5 w-2.5" />
              {copied ? "Copiado!" : "Copiar"}
            </button>
          )}
          {isProposal && (
            <>
              <button type="button" onClick={onEdit}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-next-cyan transition-colors hover:bg-next-cyan/10">
                <Pencil className="h-2.5 w-2.5" /> Editar proposta
              </button>
              <button type="button" onClick={onPDF}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-next-pink transition-colors hover:bg-next-pink/10">
                <Download className="h-2.5 w-2.5" /> PDF Proposta
              </button>
            </>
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

// ─── PropostasChat ────────────────────────────────────────────────────────────

function mapSavedProposalMessages(messages) {
  return messages?.length ? messages.filter((item) => item.role !== "system").map((m) => ({
    id: m.id, role: m.role, content: m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo,
    ts: m.created_date ? new Date(m.created_date) : null,
  })) : [WELCOME_MSG];
}

function PropostasChat({ activeConversaId, onConversaChange, ctx, ctxLoading, initialClientId = "", conversationPending = false }) {
  const navigate = useNavigate();
  const { canPerform } = useAuth();
  const [boundClient, setBoundClient] = useState("");
  const [chosenClient, setChosenClient] = useState(activeConversaId ? "" : initialClientId);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffError, setHandoffError] = useState("");
  const handoffRunning = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [messages, setMessages] = useState(() => mapSavedProposalMessages(getCachedAIMessages(activeConversaId)));
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(() => Boolean(activeConversaId && !getCachedAIMessages(activeConversaId)));
  const [historyError, setHistoryError] = useState("");
  const [conversaId, setConversaId] = useState(null);
  const [proposalCode, setProposalCode] = useState(() => getCachedAIConversation(activeConversaId)?.codigo_proposta || "");
  const [msgOrder, setMsgOrder] = useState(0);
  const [copied, setCopied] = useState(null);
  const [proposalEditorOpen, setProposalEditorOpen] = useState(false);
  const [proposalDraft, setProposalDraft] = useState("");
  const [proposalEditorError, setProposalEditorError] = useState("");
  const [savingRevision, setSavingRevision] = useState(false);
  // Persists the DB search result for the whole conversation session
  const searchCtxRef = useRef(getCachedAIValue("proposal-search", activeConversaId) || { done: false, text: "" });
  const bottomRef = useRef(null);
  const textareaRef = useAutoResizeChatTextarea(input);
  const companyIdentityReady = hasCompleteProposalCompanyIdentity(ctx?.companyIdentity);
  const selectableClients = (ctx?.clientes || []).filter(client => client.arquivado !== true);
  const confirmedClient = selectableClients.find(client => String(client.id) === chosenClient);
  const clientUnavailable = Boolean(chosenClient && !confirmedClient && !ctxLoading);
  const interactionDisabled = ctxLoading || !companyIdentityReady || conversationPending || loadingHistory || Boolean(historyError) || clientUnavailable || handoffBusy;

  useEffect(() => {
    let active = true;
    const scope = getAISessionScope();
    const valid = () => active && scope === getAISessionScope();
    async function init() {
      if (!activeConversaId) {
        setConversaId(null);
        setProposalCode("");
        setMessages([WELCOME_MSG]);
        setMsgOrder(0);
        searchCtxRef.current = { done: false, text: "" };
        setLoadingHistory(false);
        return;
      }
      try {
        const conversation = await fetchAICached("conversation", activeConversaId, async () => {
          const record = await getConversaById(activeConversaId);
          if (!record || record.tipo !== "proposta" || record.status === "excluida") throw new Error("Proposta indisponível.");
          return ensureProposalCode(record);
        });
        if (!valid()) return;
        const msgs = await fetchAICached("messages", conversation.id, () => loadMessages(conversation.id));
        if (!valid()) return;
        cacheAIValue("conversation", conversation.id, conversation);
        setConversaId(conversation.id);
        setProposalCode(conversation.codigo_proposta || "");
        setBoundClient(conversation.cliente_id || "");
        setChosenClient(conversation.cliente_id || "");
        setMessages(mapSavedProposalMessages(msgs));
        setMsgOrder(msgs.length ? Math.max(msgs.length, ...msgs.map((message) => Number(message.ordem) || 0)) : 0);
        searchCtxRef.current = getCachedAIValue("proposal-search", conversation.id) || { done: false, text: "" };
        onConversaChange?.(conversation.id);
      } catch (error) {
        if (!valid()) return;
        setConversaId(null);
        setHistoryError(error?.message || "Não foi possível abrir a proposta.");
      } finally {
        if (valid()) {
          setLoadingHistory(false);
          setTimeout(() => { if (active) bottomRef.current?.scrollIntoView({ behavior: "auto" }); }, 0);
        }
      }
    }
    void init();
    return () => { active = false; };
  }, []);

  const sendMessage = async (text) => {
    if (!companyIdentityReady) return;
    const originScope = getAISessionScope();
    const userText = text || input.trim();
    if (!userText || loading || interactionDisabled) return;
    setInput("");

    const userMsg = { id: Date.now(), role: "user", content: userText, ts: new Date() };
    const newMessages = [...messages, userMsg].filter((m) => m.id !== "welcome");
    setMessages((prev) => [...prev, userMsg]);
    const userOrder = msgOrder + 1;
    setMsgOrder(userOrder);
    setLoading(true);
    let workingConversaId = conversaId;

    try {
      if (!workingConversaId) {
        const created = await ensureProposalCode(await createNewConversa("proposta", confirmedClient ? { clienteId: confirmedClient.id } : {}));
        if (confirmedClient && created.cliente_id !== confirmedClient.id) throw new Error("O cliente da proposta não foi confirmado pelo servidor.");
        setBoundClient(created.cliente_id || "");
        workingConversaId = created.id;
        setConversaId(created.id);
        setProposalCode(created.codigo_proposta || "");
        onConversaChange?.(created.id);
      }
      if (confirmedClient && !boundClient && conversaId) {
        const linked = await associateConversaContext(workingConversaId, { clienteId: confirmedClient.id });
        if (linked?.cliente_id !== confirmedClient.id) throw new Error("O vínculo do cliente não foi confirmado.");
        setBoundClient(linked.cliente_id);
      }
      if (originScope !== getAISessionScope() || !mounted.current) return;
      await Promise.all([
        saveMessage(workingConversaId, "user", userText, userOrder),
        updateConversa(workingConversaId, userText, { titulo: makeConversationTitle(userText, "Nova proposta") }),
      ]);
      onConversaChange?.(workingConversaId);
      // Enquanto nenhum cliente for localizado, cada nova mensagem pode ser uma nova tentativa de busca.
      // Isso é importante porque os atalhos de proposta (ex.: "Criar proposta de agente de IA...")
      // vêm antes do nome do cliente e não devem encerrar a busca da conversa.
      if (confirmedClient) {
        searchCtxRef.current = {done:true,text:`=== CLIENTE CONFIRMADO NO CRM ===\n${formatClienteBlock(confirmedClient)}\nINSTRUÇÃO: Use exclusivamente este cliente. Não altere a identificação sem nova proposta.`};
      } else if (!searchCtxRef.current.done) {
        const resultados = await searchClientesNaBase(userText, ctx?.clientes || []);

        if (resultados.length === 1) {
          searchCtxRef.current.done = true;
          searchCtxRef.current.text =
            `=== RESULTADO DA BUSCA NA BASE ===\nBusca por: "${userText}"\n\nENCONTRADO — 1 cadastro compatível:\n  ${formatClienteBlock(resultados[0])}\n\nINSTRUÇÃO: Apresente este cadastro como a opção 1 e pergunte "É este cliente?". Não avance para o briefing até o usuário confirmar.`;
        } else if (resultados.length > 1) {
          searchCtxRef.current.done = true;
          const lista = resultados
            .map((c, i) => `  ${i + 1}. ${c.nome}${c.nome_fantasia ? " / " + c.nome_fantasia : ""} — ${c.segmento || c.nicho || "sem segmento"} — ${c.status || "?"}`)
            .join("\n");
          const detalhes = resultados.map(formatClienteBlock).join("\n---\n  ");
          searchCtxRef.current.text =
            `=== RESULTADO DA BUSCA NA BASE ===\nBusca por: "${userText}"\n\nENCONTRADOS — ${resultados.length} cadastros compatíveis:\n${lista}\n\nDados completos:\n  ${detalhes}\n\nINSTRUÇÃO: Liste as opções numeradas e peça ao usuário escolher qual deseja usar.`;
        } else {
          searchCtxRef.current.text =
            `=== RESULTADO DA BUSCA NA BASE ===\nBusca por: "${userText}"\n\nNENHUM cadastro encontrado nesta tentativa.\n\nINSTRUÇÃO: Se a mensagem parecer apenas um tipo de serviço/atalho de proposta, peça o nome do cliente sem afirmar que ele não existe. Se a mensagem parecer um nome, telefone, empresa ou Instagram, informe que não houve correspondência e ofereça: (1) Cadastrar agora; (2) Criar proposta avulsa; (3) Buscar por outro termo. A próxima mensagem do usuário deverá ser pesquisada novamente na base.`;
        }
      }

      if (originScope === getAISessionScope()) cacheAIValue("proposal-search", workingConversaId, searchCtxRef.current);
      const history = newMessages
        .map((m) => `${m.role === "user" ? "Usuário" : "Assistente"}: ${m.role === "assistant" ? normalizeAIContent(m.content) : m.content}`)
        .join("\n\n");
      const prompt = `${buildPropostaPrompt(ctx, searchCtxRef.current.text)}\n\n=== CONVERSA ATUAL ===\n${history}\n\nAssistente:`;

      const response = await invokeNextosAI("propostas-ia", { prompt });
      const responseText = normalizeAIContent(response);
      const aiMsg = { id: Date.now() + 1, role: "assistant", content: responseText, ts: new Date() };
      const aiOrder = userOrder + 1;
      setMsgOrder(aiOrder);
      setMessages((prev) => [...prev, aiMsg]);

      if (workingConversaId) {
        await Promise.all([
          saveMessage(workingConversaId, "assistant", responseText, aiOrder),
          updateConversa(workingConversaId, responseText, detectProposal(responseText) ? { possui_relatorio: true } : {}),
        ]);
        onConversaChange?.(workingConversaId);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: Date.now() + 1, role: "assistant", content: `Erro ao gerar resposta: ${err?.message || "tente novamente."}`, ts: new Date() },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 120);
    }
  };

  const handleCopy = (content, id) => {
    navigator.clipboard.writeText(normalizeAIContent(content) || "");
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleDownloadConversation = () => {
    const exportable = messages.filter((m) => m.id !== "welcome");
    if (!exportable.length) return;
    downloadConversationText(exportable, "propostas-ia");
  };

  const proposalMessages = messages.filter((message) => (
    message.role === "assistant" && detectProposal(normalizeAIContent(message.content))
  ));
  const lastProposalMessage = proposalMessages.at(-1) || null;
  const lastProposalContent = lastProposalMessage ? normalizeAIContent(lastProposalMessage.content) : "";

  const openContractDraft = async () => {
    if (!conversaId || !lastProposalMessage || !confirmedClient || handoffRunning.current || interactionDisabled || loading || savingRevision || !canPerform("create", "Contrato")) return;
    const originScope = getAISessionScope();
    const current = () => mounted.current && originScope === getAISessionScope();
    handoffRunning.current = true; setHandoffBusy(true); setHandoffError("");
    try {
      // A manual choice is explicit; never infer the contract customer from AI text.
      const confirmed = await associateConversaContext(conversaId, { clienteId: confirmedClient.id });
      if (!current()) return;
      if (confirmed?.cliente_id !== confirmedClient.id || confirmed?.id !== conversaId) throw new Error("O vínculo da proposta não foi confirmado.");
      setBoundClient(confirmed.cliente_id);
      if (confirmed.possui_relatorio !== true || !confirmed.codigo_proposta || confirmed.tipo !== "proposta" || !["ativa","finalizada"].includes(confirmed.status) || confirmed.arquivado === true) throw new Error("A versão final ainda não foi confirmada. Salve a proposta revisada antes de criar o contrato.");
      const query = new URLSearchParams({novo:"1",cliente:confirmed.cliente_id,proposta:confirmed.id});
      navigate("/os/contratos?" + query.toString());
    } catch(error) { if (current()) setHandoffError(error?.message || "Não foi possível confirmar o cliente da proposta."); }
    finally { handoffRunning.current = false; if (current()) setHandoffBusy(false); }
  };

  const openProposalEditor = (content = lastProposalContent) => {
    setProposalDraft(normalizeAIContent(content) || "");
    setProposalEditorError("");
    setProposalEditorOpen(true);
  };

  const handleSaveProposalRevision = async () => {
    const revised = String(proposalDraft || "").trim();
    if (!revised) {
      setProposalEditorError("A proposta não pode ficar vazia.");
      return;
    }
    if (!detectProposal(revised)) {
      setProposalEditorError("Mantenha o título “Proposta Comercial” e a estrutura principal da proposta. Você pode editar livremente textos, valores, prazos, escopo e condições comerciais.");
      return;
    }
    if (!conversaId) {
      setProposalEditorError("Não foi possível identificar a conversa para salvar esta revisão.");
      return;
    }

    const aiOrder = msgOrder + 1;
    const optimisticId = `revision-pending-${Date.now()}`;
    const previousMsgOrder = msgOrder;

    // A revisão passa a ser a versão visível imediatamente. A gravação persiste
    // em seguida; se falhar, o item otimista é removido e o editor reabre.
    setSavingRevision(true);
    setProposalEditorError("");
    setMsgOrder(aiOrder);
    setMessages((prev) => [...prev, {
      id: optimisticId,
      role: "assistant",
      content: revised,
      ts: new Date(),
    }]);
    setProposalEditorOpen(false);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 60);

    try {
      const [saved, updated] = await Promise.all([
        saveMessage(conversaId, "assistant", revised, aiOrder),
        updateConversa(conversaId, revised, { possui_relatorio: true }),
      ]);
      setMessages((prev) => prev.map((message) => message.id === optimisticId
        ? { ...message, id: saved?.id || optimisticId, ts: saved?.created_date ? new Date(saved.created_date) : message.ts }
        : message));
      onConversaChange?.(conversaId, updated);
    } catch (revisionError) {
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      setMsgOrder(previousMsgOrder);
      setProposalEditorError(revisionError?.message || "Não foi possível salvar a versão revisada da proposta.");
      setProposalEditorOpen(true);
    } finally {
      setSavingRevision(false);
    }
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const isFirstMessage = messages.length <= 1;

  return (
    <div className="os-ai-chat flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card min-h-0">
      {proposalCode && (
        <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/40 px-4 py-2 text-[11px] text-muted-foreground">
          <span>Identificação desta proposta</span>
          <span className="font-mono font-semibold text-foreground">Proposta nº {proposalCode}</span>
        </div>
      )}
      {lastProposalMessage && (
        <div className="os-ai-current-version os-ai-current-version--proposal flex min-w-0 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2 sm:px-4">
          <span className="mr-auto text-xs text-muted-foreground">Versão atual da proposta</span>
          <button type="button" onClick={() => openProposalEditor(lastProposalContent)}
            className="flex items-center gap-1.5 rounded-lg border border-next-cyan/30 bg-next-cyan/10 px-2.5 py-1.5 text-xs font-semibold text-next-cyan hover:bg-next-cyan/15">
            <Pencil className="h-3.5 w-3.5" /> Editar
          </button>
          <button type="button" onClick={() => exportPropostaPDF(lastProposalContent, "Proposta Comercial", ctx?.companyIdentity, proposalCode)}
            className="flex items-center gap-1.5 rounded-lg bg-next-pink px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-next-pink/90">
            <Download className="h-3.5 w-3.5" /> PDF
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-secondary/40 px-3 py-2 text-xs">
        <label className="flex min-w-0 flex-1 items-center gap-2">Cliente <select aria-label="Cliente da proposta" value={chosenClient} disabled={Boolean(boundClient) || handoffBusy || loading || loadingHistory || savingRevision || ctxLoading} onChange={event => {setChosenClient(event.target.value);setHandoffError("");}} className="min-w-0 flex-1 rounded-lg border border-border bg-card p-2 text-foreground"><option value="">Selecione ou crie proposta avulsa</option>{clientUnavailable ? <option value={chosenClient}>Cliente indisponível</option> : null}{selectableClients.map(client => <option key={client.id} value={client.id}>{client.nome_fantasia || client.nome}</option>)}</select></label>
        {lastProposalMessage && conversaId && canPerform("create", "Contrato") ? <button type="button" disabled={!confirmedClient || interactionDisabled || loading || savingRevision} onClick={() => void openContractDraft()} className="rounded-lg border border-next-cyan/30 px-3 py-2 font-semibold text-next-cyan disabled:opacity-40">Preparar contrato</button> : null}
        {lastProposalMessage && conversaId && canPerform("create", "Contrato") ? <p className="w-full text-muted-foreground">Confirme o cliente e revise a proposta antes de preparar o contrato. Nenhuma cobrança será criada aqui.</p> : null}
        {clientUnavailable ? <p role="alert" className="w-full text-red-400">O cliente selecionado não está disponível. Confira o CRM.</p> : null}
        {handoffError ? <p role="alert" className="w-full text-red-400">{handoffError}</p> : null}
      </div>
      {/* Messages */}
      <div className="os-ai-chat-messages min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden space-y-3 px-3 py-4 sm:px-5">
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
            onEdit={() => openProposalEditor(msg.content)}
            onPDF={() => exportPropostaPDF(normalizeAIContent(msg.content), "Proposta Comercial", ctx?.companyIdentity, proposalCode)}
          />
        ))}
        {loading && (
          <div className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground" aria-label="Propostas IA está respondendo">
            <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink [animation-delay:-0.3s]" />
            <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink [animation-delay:-0.15s]" />
            <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink" />
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Suggestions — only on first message */}
      {isFirstMessage && !loadingHistory && (
        <div className="os-ai-suggestions border-t border-border px-4 py-3">
          <p className="mb-2 text-xs text-muted-foreground">
            Digite o nome do cliente ou escolha uma sugestão:
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              "Criar proposta para gestão de marketing",
              "Criar proposta de site + tráfego pago",
              "Criar proposta de agente de IA para WhatsApp",
              "Criar proposta de identidade visual + impressos",
            ].map((s) => (
              <button key={s} type="button" onClick={() => void sendMessage(s)} disabled={interactionDisabled}
                className="flex items-center gap-1 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs text-foreground hover:border-next-pink/30 hover:bg-next-pink/5 hover:text-next-pink disabled:opacity-40">
                <ChevronRight className="h-3 w-3" />{s}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input */}
      <div className="os-ai-composer bg-card/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4">
        {historyError ? <p role="alert" className="mb-2 text-xs text-red-400">{historyError} Selecione novamente a conversa para tentar de novo.</p> : null}
        {!ctxLoading && !companyIdentityReady && (
          <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            Cadastre a identificação jurídica da empresa em AppConfig antes de gerar ou exportar propostas.
          </div>
        )}
        {messages.length > 1 && (
          <div className="mb-3 flex justify-end">
            <button type="button" onClick={handleDownloadConversation}
              className="hidden items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground hover:opacity-80 sm:flex">
              <Download className="h-3.5 w-3.5" /> Baixar histórico
            </button>
          </div>
        )}
        <div className="os-ai-composer-row flex min-w-0 items-end gap-1 rounded-[1.65rem] border border-border bg-secondary/70 p-1.5 pl-2 shadow-sm transition focus-within:border-next-pink/40 focus-within:bg-secondary">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKey}
            aria-label="Mensagem para Propostas IA"
            placeholder="Pergunte ao Propostas IA"
            rows={1}
            disabled={loading || interactionDisabled}
            className="os-ai-composer-input min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2.5 text-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50"
          />
          <AudioTranscriptionButton compact disabled={loading || interactionDisabled} onTranscribed={(text) => setInput((current) => current ? `${current.trimEnd()} ${text}` : text)} />
          <button type="button" onClick={() => void sendMessage()}
            disabled={loading || interactionDisabled || !input.trim()}
            className="os-ai-send-button flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-next-pink text-white transition hover:bg-next-pink/90 disabled:bg-foreground/10 disabled:text-muted-foreground disabled:opacity-100">
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>

      {proposalEditorOpen && (
        <div className="os-modal-overlay fixed inset-0 z-[90] flex items-center justify-center overflow-x-hidden bg-black/80 p-3 backdrop-blur-sm sm:p-6" onClick={() => !savingRevision && setProposalEditorOpen(false)}>
          <div className="os-modal-panel flex max-h-[calc(100dvh-2rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-3 sm:px-5">
              <div>
                <h3 className="font-black text-foreground">Editar proposta</h3>
                <p className="mt-1 text-xs text-muted-foreground">Edite textos, escopo, valores, prazos e condições. A proposta original permanece no histórico; ao salvar, a revisão vira a versão atual usada no PDF.</p>
              </div>
              <button type="button" disabled={savingRevision} onClick={() => setProposalEditorOpen(false)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40" aria-label="Fechar editor">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5">
              <textarea
                value={proposalDraft}
                onChange={(event) => setProposalDraft(event.target.value)}
                className="min-h-[55dvh] w-full max-w-full resize-y rounded-xl border border-border bg-background p-4 font-mono text-[12px] leading-5 text-foreground focus:border-next-cyan/50 focus:outline-none"
                spellCheck="true"
                aria-label="Conteúdo editável da proposta"
              />
              {proposalEditorError ? <p className="mt-2 text-xs text-red-400">{proposalEditorError}</p> : null}
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Mantenha “Proposta Comercial” e os títulos principais para preservar o layout do PDF. Tabelas em Markdown continuam editáveis normalmente.</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
              <button type="button" disabled={savingRevision} onClick={() => setProposalEditorOpen(false)} className="rounded-xl border border-border bg-secondary px-4 py-2 text-sm text-foreground disabled:opacity-40">Cancelar</button>
              <button type="button" disabled={savingRevision || !proposalDraft.trim()} onClick={() => void handleSaveProposalRevision()} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
                {savingRevision ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {savingRevision ? "Salvando..." : "Salvar versão revisada"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function OSPropostas() {
  const [params, setParams] = useSearchParams();
  const initialClientId = params.get("cliente") || "";
  const clearClientContext = () => { if (!initialClientId) return; const next = new URLSearchParams(params); next.delete("cliente"); setParams(next, {replace:true}); };
  const [activeConversaId, setActiveConversaId] = useState(null);
  const [chatKey, setChatKey] = useState(0);
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [creatingChat, setCreatingChat] = useState(false);
  const [newChatError, setNewChatError] = useState("");
  const { data: ctx, isLoading: ctxLoading } = usePropostaContext();
  const isDesktop = useRoteiroDesktopViewport();

  const handleConversaChange = (id) => {
    setSidebarRefresh((r) => r + 1);
    if (id === null) {
      setActiveConversaId(null);
      setChatKey((k) => k + 1);
    } else {
      setActiveConversaId(id);
    }
  };

  const handleSelectConversa = (id) => {
    clearClientContext();
    setActiveConversaId(id);
    setChatKey((k) => k + 1);
    setMobileSidebarOpen(false);
  };

  const handleNewChat = () => {
    clearClientContext();
    setCreatingChat(false);
    setNewChatError("");
    setActiveConversaId(null);
    setChatKey((k) => k + 1);
    setMobileSidebarOpen(false);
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
            <h1 className="truncate text-2xl font-black text-foreground">Propostas</h1>
            <p className="hidden text-xs text-muted-foreground sm:block">CRM, proposta e PDF em um só fluxo</p>
          </div>
        </div>
        {ctxLoading ? <Loader2 className="hidden h-4 w-4 shrink-0 animate-spin text-muted-foreground sm:block" aria-label="Carregando base de leads" /> : null}
        <button type="button" aria-label="Novo chat" title="Novo chat" onClick={handleNewChat} disabled={creatingChat} className="os-mobile-compact-action inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white disabled:opacity-70 xl:hidden"><Plus className="h-3.5 w-3.5" /> Novo</button>
      </div>

      <div className="flex flex-1 gap-4 min-h-0 overflow-hidden">
        {sidebarOpen && isDesktop && (
          <div className="hidden xl:block">
          <ConversasSidebar
            activeConversaId={activeConversaId}
            onSelect={handleSelectConversa}
            onNewChat={handleNewChat}
            refresh={sidebarRefresh}
            tipo="proposta"
          />
          </div>
        )}
        <PropostasChat
          key={chatKey}
          activeConversaId={activeConversaId}
          onConversaChange={handleConversaChange}
          ctx={ctx}
          ctxLoading={ctxLoading}
          initialClientId={initialClientId}
          conversationPending={creatingChat}
        />
      </div>
      {newChatError ? <p className="mt-2 text-xs text-red-400">{newChatError}</p> : null}
      <MobileChatDrawer open={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)}>
        <ConversasSidebar activeConversaId={activeConversaId} onSelect={handleSelectConversa} onNewChat={handleNewChat} refresh={sidebarRefresh} tipo="proposta" />
      </MobileChatDrawer>
    </div>
  );
}
