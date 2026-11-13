// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Copy, Download, Eye, Send, Loader2, Trash2, Printer, Pencil, Save, X } from "lucide-react";
import { sendMessageToAgent, parseAgentResponse, getSavedRoteiros, saveRoteiros, clearRoteiros } from "./roteiroAgent";
import { buildRoteiroPackagePdf, exportPDFCliente, exportPDFVideomaker, parseRoteirosFromText } from "./exportRoteirosPDF";
import { roteiroContentHash, roteiroPdfMatchesApprovedContent, savedRoteiroPdf } from "./roteiroApprovalSync";
import { RoteiroDriveStatus } from "./RoteiroDriveStatus";
import useRoteiroAIHealth from "@/features/os/roteiros/useRoteiroAIHealth";
import { salvarRoteirosGeradosPeca, vincularPdfProducaoRoteiroAoPacote } from "@/commands/producao/peca.commands";
import { IdeiaCard, printRoteiroCliente, printRoteiroVideomaker } from "./RoteiroCard";
import { associateConversaContext, createNewConversa, downloadConversationText, getConversaById, getOrCreateConversa, loadMessages, makeConversationTitle, saveMessage, updateConversa, archiveAndNew } from "./conversaIAService";
import MessageActions from "./MessageActions";
import { unwrapCommandResult } from "@/services/core/command-result";
import { AudioTranscriptionButton } from "@/components/os/AudioTranscriptionButton";
import { useAutoResizeChatTextarea } from "@/hooks/useAutoResizeChatTextarea";
import { AIMessageContent } from "@/components/os/AIMessageContent";
import { normalizeAIContent } from "@/services/ai/aiResponse";
import { useCiclosMensais, useClientes, useEnsureDriveStructureMutation, usePecas } from "@/hooks/next-os/useNextOS";
import { driveService } from "@/services/drive/drive.service";
import { safeErrorLog } from "@/lib/safe-error";
import { fetchAICached, getCachedAIMessages } from "./aiHistoryCache";
import { AIAssistantAvatar } from "@/components/os/AIAssistantAvatar";
import { authorizedDataService } from "@/services/access/access.service";
import { toast } from "sonner";
import { associateRoteiroGenerationContext, linkLatestRoteiroGenerationPdf, listRoteiroGenerationsByConversation, registerLatestRoteiroRevision, registerRoteiroGeneration, totalRoteirosFromGenerations } from "./roteiroGenerationHistory";
import { latestPackageApproval, makePackageApprovalMarker, mergeRoteiroPackage, planPortalScriptRevision, portalScriptRevisionPrompt, resolveRevisionTargets, roteiroPackageToText, roteiroVideoNumber } from "./roteiroPackage";
import { deriveRevisionState } from "./roteiroRevisionState";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";

const WELCOME_MESSAGE = {
  role: "assistant",
  content: "Oi! 👋 Vamos criar um conteúdo com potencial de crescimento.\n\nMe diga o assunto ou objetivo do vídeo. Se quiser, inclua nicho, formato e quantidade. Eu cuido de gancho, retenção, recompensa e compartilhamento.",
};
const PACKAGE_SCRIPTABLE_TYPES = new Set(["reels", "video_curto", "storytelling", "criativo_campanha", "video_institucional", "stories"]);

function CompactPackageMessage({ content }) {
  const videos = parseRoteirosFromText(normalizeAIContent(content));
  if (!videos.length) return <AIMessageContent content={content} />;

  return (
    <div className="space-y-2">
      {videos.map((video, index) => {
        const number = roteiroVideoNumber(video, index);
        const takes = Array.isArray(video?.takes) ? video.takes : [];
        return (
          <details key={number + "-" + (video?.titulo || index)} className="overflow-hidden rounded-xl border border-border bg-background/40" open={videos.length === 1}>
            <summary className="cursor-pointer list-none px-3 py-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-[0.14em] text-next-pink">V{number}</p>
                  <p className="mt-0.5 text-sm font-bold leading-snug text-foreground">{video?.titulo || ("Vídeo " + number)}</p>
                  {video?.gancho ? <p className="mt-1 text-xs leading-relaxed text-muted-foreground"><strong className="text-foreground/80">Gancho:</strong> {video.gancho}</p> : null}
                </div>
                <span className="shrink-0 text-[10px] font-semibold text-next-cyan">{video?.duracao_alvo || ""}</span>
              </div>
            </summary>
            <div className="space-y-2 border-t border-border px-3 py-3">
              {takes.map((take, takeIndex) => (
                <div key={takeIndex} className="rounded-lg bg-secondary/70 px-3 py-2">
                  <p className="text-[10px] font-black uppercase tracking-wider text-next-cyan">Take {takeIndex + 1}</p>
                  {take?.imagem ? <p className="mt-1 text-xs text-muted-foreground">{take.imagem}</p> : null}
                  {take?.fala && take.fala !== "N/A" ? <p className="mt-1 text-sm leading-relaxed text-foreground">“{take.fala}”</p> : null}
                </div>
              ))}
              {video?.cta ? <p className="text-xs leading-relaxed text-muted-foreground"><strong className="text-foreground/80">Fechamento:</strong> {video.cta?.fala || video.cta?.cta || "N/A"}</p> : null}
              {video?.legenda ? <p className="text-xs leading-relaxed text-muted-foreground"><strong className="text-foreground/80">Legenda:</strong> {video.legenda}</p> : null}
            </div>
          </details>
        );
      })}
    </div>
  );
}

function MessageBubble({ msg, onCopy, copiedId, msgId, clienteNome, canal, pdfPreviewOptions, compactRoteiros = false, showActions = true }) {
  const isUser = msg.role === "user";

  return (
    <div className={`os-ai-message-row flex min-w-0 ${isUser ? "os-ai-message-row--user justify-end" : "os-ai-message-row--assistant justify-start"}`}>
      <div className={`os-ai-message-stack flex min-w-0 flex-col gap-1 ${isUser ? "max-w-[86%] items-end" : "w-full max-w-full items-start"}`}>
        <div className={`os-ai-message text-sm ${isUser
          ? "os-ai-message--user rounded-[1.35rem] bg-foreground/[0.07] px-4 py-2.5 leading-5 text-foreground"
          : "os-ai-message--assistant w-full px-1 py-0.5 text-foreground"}`}>
          {isUser
            ? <p className="whitespace-pre-wrap break-words">{msg.content}</p>
            : compactRoteiros
              ? <CompactPackageMessage content={msg.content} />
              : <AIMessageContent content={msg.content} />}
        </div>
        {!isUser && onCopy && showActions && (
          <MessageActions
            content={msg.content}
            clienteNome={clienteNome}
            canal={canal}
            copiedId={copiedId}
            msgId={msgId}
            onCopy={onCopy}
            pdfPreviewOptions={pdfPreviewOptions}
          />
        )}
        {isUser && onCopy && (
          <button
            type="button"
            onClick={() => onCopy(msg.content, msgId, false)}
            className="os-ai-bubble-copy flex items-center gap-1 self-end rounded-lg px-2 py-1 text-[10px] font-semibold text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground"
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
    <div className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground" aria-label="Roteiros IA está respondendo">
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink [animation-delay:-0.3s]" />
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink [animation-delay:-0.15s]" />
      <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-next-pink" />
    </div>
  );
}

export function RoteiroIAChat({ clienteId = "", cicloId = "", pecaId, pecaNome, clienteNome, cicloNome, cicloBriefing = "", cicloPautas = "", canal, tipoPeca, produto, onRoteirosSalvos, onMonthlyRequestFinished, monthlyGenerationRequest = null, showHeader = true, activeConversaId = null, onConversaChange, conversationPending = false, conversationError = "" }) {
  // Consultas auxiliares só começam depois da abertura da conversa.
  const [conversaId, setConversaId] = useState(null);
  const [conversa, setConversa] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(() => Boolean(activeConversaId && !getCachedAIMessages(activeConversaId)));
  const [historyLoadError, setHistoryLoadError] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  const historyRecoveryCountRef = useRef(0);
  const historyRecoveryTimerRef = useRef(null);
  const lastGenerationConversationRef = useRef("");
  const healthReady = !conversationPending && !loadingHistory && !historyLoadError;
  const startupReady = healthReady && Boolean(conversaId);
  const { configured, healthError } = useRoteiroAIHealth(healthReady);

  const [msgOrder, setMsgOrder] = useState(() => {
    const cached = activeConversaId ? getCachedAIMessages(activeConversaId) : null;
    return cached?.length ? Math.max(cached.length, ...cached.map((message) => Number(message.ordem) || 0)) : 0;
  });
  const [messages, setMessages] = useState(() => {
    const cached = activeConversaId && getCachedAIMessages(activeConversaId);
    return cached?.length
      ? cached.filter((message) => message.role !== "system").map((m) => ({ role: m.role, content: m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo }))
      : [WELCOME_MESSAGE];
  });
  const [visibleMessageCount, setVisibleMessageCount] = useState(12);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [roteiros, setRoteiros] = useState(null);
  const [briefing, setBriefing] = useState("");
  const [error, setError] = useState("");
  // Retomada conservadora de uma geração interrompida por 429/500.
  const [failedSend, setFailedSend] = useState(null);
  const sendInFlightRef = useRef(false);
  const [copiedId, setCopiedId] = useState(null);
  const [companyBranding, setCompanyBranding] = useState({});
  const [roteiroEditorOpen, setRoteiroEditorOpen] = useState(false);
  const [roteiroDraft, setRoteiroDraft] = useState("");
  const [roteiroEditorError, setRoteiroEditorError] = useState("");
  const [savingRevision, setSavingRevision] = useState(false);
  const [generationHistory, setGenerationHistory] = useState([]);
  const [draftPackage, setDraftPackage] = useState([]);
  const [approvedPackage, setApprovedPackage] = useState([]);
  const [approvedPackageMessageId, setApprovedPackageMessageId] = useState("");
  const [preservedPackageNumbers, setPreservedPackageNumbers] = useState([]);
  const [approvingPackage, setApprovingPackage] = useState(false);
  const [approvalStage, setApprovalStage] = useState("");
  // O status só indica envio concluído após confirmação de cada arquivo.
  const [driveUploadStatus, setDriveUploadStatus] = useState({});
  const [expectedPdfHashes, setExpectedPdfHashes] = useState({});
  const approvalInFlightRef = useRef(false);
  const [portalTargetOverride, setPortalTargetOverride] = useState({ key: "", targets: [] });
  const clientes = useClientes(startupReady && Boolean(conversa?.cliente_id || clienteId)).data || [];
  const ciclos = useCiclosMensais(startupReady && Boolean(conversa?.ciclo_mensal_id || cicloId)).data || [];
  const pecas = usePecas(startupReady && Boolean(conversa?.ciclo_mensal_id || conversa?.peca_conteudo_id || cicloId || pecaId)).data || [];
  const ensureDriveStructure = useEnsureDriveStructureMutation();

  const handleCopy = (content, id, shouldNormalize = true) => {
    const copyContent = shouldNormalize ? normalizeAIContent(content) : String(content ?? "");
    navigator.clipboard.writeText(copyContent)
      .then(() => { setCopiedId(id); setTimeout(() => setCopiedId(null), 1800); })
      .catch(() => { setCopiedId("error_" + id); setTimeout(() => setCopiedId(null), 1800); });
  };
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);
  useAutoResizeChatTextarea(input, textareaRef);
  const lastMonthlyRequestRef = useRef("");

  useEffect(() => () => window.clearTimeout(historyRecoveryTimerRef.current), []);

  useEffect(() => {
    if (!startupReady) return;
    let active = true;
    authorizedDataService.getCompanyBranding()
      .then((branding) => { if (active) setCompanyBranding(branding || {}); })
      .catch(() => { if (active) setCompanyBranding({}); });
    return () => { active = false; };
  }, [startupReady]);

  useEffect(() => {
    let active = true;
    if (!conversaId || !startupReady) {
      if (!conversaId) setGenerationHistory([]);
      return () => { active = false; };
    }
    // Uma falha temporária não apaga o histórico já confirmado nem cria
    // a impressão de que faltam todos os roteiros. Novo chat começa vazio.
    if (lastGenerationConversationRef.current !== conversaId) {
      setGenerationHistory([]);
      lastGenerationConversationRef.current = conversaId;
    }
    let inFlight = false;
    let lastRefreshAt = 0;
    const refreshGenerations = (force = false) => {
      if (inFlight || (!force && Date.now() - lastRefreshAt < 10_000)) return;
      inFlight = true;
      lastRefreshAt = Date.now();
      void listRoteiroGenerationsByConversation(conversaId)
        .then((rows) => { if (active) setGenerationHistory(rows); })
        .catch(() => { /* preservar o histórico confirmado na mesma conversa */ })
        .finally(() => { inFlight = false; });
    };
    refreshGenerations(true);
    // O cliente pode solicitar ajuste enquanto a equipe está em outro app.
    const refreshOnResume = () => {
      if (!document.visibilityState || document.visibilityState === "visible") refreshGenerations();
    };
    window.addEventListener("focus", refreshOnResume);
    document.addEventListener("visibilitychange", refreshOnResume);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshOnResume);
      document.removeEventListener("visibilitychange", refreshOnResume);
    };
  }, [conversaId, startupReady]);

  // Carrega conversa ao montar (activeConversaId controlado pelo pai via key={chatKey})
  useEffect(() => {
    async function initConversa() {
      const cached = activeConversaId ? getCachedAIMessages(activeConversaId) : null;
      setLoadingHistory(Boolean(activeConversaId && !cached));
      setError("");
      setHistoryLoadError(false);
      if (!activeConversaId) {
        setConversaId(null);
        setConversa(null);
        setMessages([WELCOME_MESSAGE]);
        setMsgOrder(0);
        setLoadingHistory(false);
        return;
      }
      try {
        let current;
        if (activeConversaId) {
          // Falha transitória de leitura não pode criar outra conversa e esconder
          // o pacote existente. Só reconstruímos o vínculo quando houver 404.
          try {
            current = await fetchAICached("conversation", activeConversaId, () => getConversaById(activeConversaId));
          } catch (readError) {
            const status = Number(readError?.status ?? readError?.response?.status ?? readError?.data?.status ?? 0);
            if (status !== 404) throw readError;
          }
          if (!current?.id) {
            current = await getOrCreateConversa({ clienteId, cicloId, pecaId });
          }
          setConversaId(current.id);
        }

        if (!current) return;

        // Nunca transforma silenciosamente um chat do ciclo em chat de um entregável
        // nem reutiliza um chat de peça quando a tela pediu o pacote do ciclo.
        const currentPieceId = String(current?.peca_conteudo_id || "").trim();
        const currentCycleId = String(current?.ciclo_mensal_id || "").trim();
        const currentClientId = String(current?.cliente_id || "").trim();
        const requestedClientId = String(clienteId || "").trim();
        const requestedPieceId = String(pecaId || "").trim();
        const requestedCycleId = String(cicloId || "").trim();
        // Se a URL informa uma conversa, nunca trocar silenciosamente por
        // outra nem abrir histórico de cliente/ciclo diferente.
        if ((requestedClientId && currentClientId && requestedClientId !== currentClientId)
          || (requestedCycleId && currentCycleId && requestedCycleId !== currentCycleId)) {
          throw Object.assign(new Error("A conversa não está vinculada ao ciclo esperado."), { code: "CONVERSATION_CONTEXT_MISMATCH" });
        }
        const scopeMismatch = (requestedPieceId && currentCycleId && currentPieceId !== requestedPieceId)
          || (!requestedPieceId && requestedCycleId && currentPieceId);

        if (scopeMismatch) {
          current = await getOrCreateConversa({ clienteId, cicloId, pecaId });
          setConversaId(current.id);
        }

        const shouldAssociateKnownContext = Boolean(clienteId) && (
          !current.cliente_id
          || (cicloId && !current.ciclo_mensal_id)
          || (pecaId && !current.peca_conteudo_id)
        );
        if (shouldAssociateKnownContext) {
          const associated = await associateConversaContext(current.id, { clienteId, cicloId, pecaId });
          current = { ...current, ...associated };
        }

        setConversa(current);
        // Conferir o escopo antes de carregar mensagens: impede buscar dados
        // de outro cliente e evita uma chamada desperdiçada se a conversa falhar.
        const msgs = await fetchAICached("messages", current.id, () => loadMessages(current.id));
        if (msgs.length > 0) {
          const approvalEntry = latestPackageApproval(msgs);
          const visibleMessages = msgs.filter((message) => message.role !== "system");
          setMessages(visibleMessages.map((m) => ({ role: m.role, content: m.role === "assistant" ? normalizeAIContent(m.conteudo) : m.conteudo })));
          setMsgOrder(Math.max(msgs.length, ...msgs.map((message) => Number(message.ordem) || 0)));

          const latestScriptMessage = [...visibleMessages].reverse().find((message) => {
            if (message.role !== "assistant") return false;
            return parseRoteirosFromText(normalizeAIContent(message.conteudo)).length > 0;
          });
          const approvalIsCurrent = Boolean(approvalEntry
            && Number(approvalEntry.message?.ordem || 0) >= Number(latestScriptMessage?.ordem || 0));
          const latestDraft = approvalIsCurrent
            ? approvalEntry.approval.videos
            : latestScriptMessage
              ? parseRoteirosFromText(normalizeAIContent(latestScriptMessage.conteudo))
              : approvalEntry?.approval?.videos || [];
          setDraftPackage(latestDraft);
          setApprovedPackage(approvalEntry?.approval?.videos || []);
          setApprovedPackageMessageId(approvalEntry?.approval?.sourceMessageId || "");
        }
        window.clearTimeout(historyRecoveryTimerRef.current);
        historyRecoveryCountRef.current = 0;
        onConversaChange?.(current.id, current);
      } catch (e) {
        console.error("Erro ao inicializar conversa", safeErrorLog(e, "Inicializacao da conversa indisponivel."));
        setHistoryLoadError(true);
        const status = Number(e?.status ?? e?.response?.status ?? e?.data?.status ?? 0);
        // Reabrir o MESMO historico apos falha transitoria, sem reenviar mensagens
        // ou criar conversa substituta. As tentativas sao limitadas.
        if ((status === 0 || status === 408 || status === 429 || status >= 500)
          && historyRecoveryCountRef.current < 2) {
          const attempt = ++historyRecoveryCountRef.current;
          window.clearTimeout(historyRecoveryTimerRef.current);
          historyRecoveryTimerRef.current = window.setTimeout(() => {
            if (document.visibilityState !== "hidden" && navigator.onLine !== false) {
              setHistoryRetry((value) => value + 1);
            }
          }, attempt * 5_000);
        }
        const contextMismatch = e?.code === "CONVERSATION_CONTEXT_MISMATCH";
        setError(contextMismatch
          ? "A conversa não está vinculada ao ciclo esperado. Abra a tarefa de roteiros novamente."
          : "Não foi possível carregar o histórico desta conversa. Tente novamente.");
        // Não deixar uma geração automatizada eternamente pendente quando a
        // URL referencia uma conversa de outro ciclo/cliente.
        if (contextMismatch && monthlyGenerationRequest?.id) onMonthlyRequestFinished?.();
      } finally {
        setLoadingHistory(false);
      }
    }
    void initConversa();
  }, [historyRetry]);

  const conversationHasClient = Boolean(conversa?.cliente_id);
  const cycleDataAvailable = Boolean(String(cicloBriefing || "").trim() || String(cicloPautas || "").trim());
  const linkedCycleWelcome = cycleDataAvailable && (conversa?.ciclo_mensal_id || cicloId)
    ? "Oi! O briefing e as pautas de " + (cicloNome || "este ciclo") + " já estão carregados. Posso preparar os roteiros a partir desse planejamento sem você precisar repetir as informações."
    : null;
  const packageMode = Boolean((conversa?.ciclo_mensal_id || cicloId) && !(conversa?.peca_conteudo_id || pecaId));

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

  // Contexto operacional do entregável ou do pacote inteiro do ciclo.
  const getContextMessage = () => {
    const parts = [];
    if (pecaNome) parts.push(`Estou gerando roteiro para o entregável: "${pecaNome}"`);
    else if (packageMode) parts.push("Estou trabalhando no pacote de roteiros do ciclo mensal.");
    if (clienteNome) parts.push(`Cliente: ${clienteNome}`);
    if (cicloNome) parts.push(`Ciclo: ${cicloNome}`);
    if (canal) parts.push(`Canal: ${canal}`);
    if (tipoPeca) parts.push(`Tipo de entregável: ${tipoPeca}`);
    if (produto) parts.push(`Produto: ${produto}`);

    const resolvedCycleId = conversa?.ciclo_mensal_id || cicloId;
    if (packageMode && resolvedCycleId) {
      const cycleScriptPieces = pecas
        .filter((piece) => piece?.arquivado !== true
          && piece?.ciclo_mensal_id === resolvedCycleId
          && piece?.status_da_peca !== "cancelado"
          && PACKAGE_SCRIPTABLE_TYPES.has(String(piece?.tipo_de_peca || "")))
        .sort((left, right) => Number(left?.ordem_da_peca || 0) - Number(right?.ordem_da_peca || 0));
      const pieceResolved = (piece) => piece?.publicado === true
        || piece?.status_da_peca === "publicado"
        || String(piece?.status_roteiro || "").toLowerCase() === "gerado"
        || Boolean(String(piece?.roteiro_conversa_id || "").trim())
        || Boolean(String(piece?.roteiros_ia || "").trim())
        || Boolean(String(piece?.roteiro_drive_url || "").trim());
      const pendingPieces = cycleScriptPieces.filter((piece) => !pieceResolved(piece));
      const resolvedPieces = cycleScriptPieces.filter(pieceResolved);
      if (pendingPieces.length) {
        parts.push(`ENTREGÁVEIS AINDA SEM ROTEIRO (${pendingPieces.length}): ${pendingPieces.map((piece) => piece.nome_peca).join(" | ")}`);
      }
      if (resolvedPieces.length) {
        parts.push(`ENTREGÁVEIS JÁ RESOLVIDOS (${resolvedPieces.length}): ${resolvedPieces.map((piece) => piece.nome_peca).join(" | ")}. Não substitua nem conte estes como novos roteiros.`);
      }
    }

    const operationalContext = parts.join(" | ");
    const briefing = String(cicloBriefing || "").trim();
    const pautas = String(cicloPautas || "").trim();
    if (!operationalContext && !briefing && !pautas) return null;
    return [
      operationalContext,
      briefing ? `BRIEFING MENSAL DO CICLO (REFERÊNCIA INICIAL):\n${briefing}` : "",
      pautas ? `PAUTAS / PLANO DO MÊS (REFERÊNCIA INICIAL):\n${pautas}` : "",
      "O briefing e as pautas são uma fotografia inicial e podem estar desatualizados. Qualquer correção explícita mais recente do usuário sobre nome, campanha, oferta, preço, CTA, formato, método ou abordagem substitui a informação antiga e não pode ser revertida pelo briefing. Preserve somente fatos e restrições que não tenham sido corrigidos e não invente informações ausentes.",
    ].filter(Boolean).join("\n\n");
  };

  const hasStrongNewGenerationIntent = (text = "") => {
    const normalized = text.toLowerCase();
    return /(^|\s)(gere|gerar|crie|criar|faça|fazer|quero|preciso|monte|montar|produza|gera|cria)(\s|\S){0,80}(\d+\s*(vídeo|video|roteiro|ideia)|roteiros|vídeos|videos|ideias)/i.test(normalized)
      || /(nova\s+gera[cç][aã]o|gerar\s+do\s+zero|come[cç]ar\s+do\s+zero|roteiros\s+novos|novos\s+roteiros)/i.test(normalized);
  };

  const buildCleanGenerationMessage = (text) => {
    const contextPrefix = getContextMessage();
    const base = contextPrefix ? `${contextPrefix}\n\n${text}` : text;
    return `${base}\n\nINSTRUÇÃO TÉCNICA DO SISTEMA:\nEsta é uma NOVA GERAÇÃO DO ZERO. Ignore roteiros, numeração e ideias anteriores. Comece em **Vídeo 1**. Priorize ideia forte, gancho em 0–2s, retenção, recompensa e motivo natural para compartilhar. Para Reels/vídeo curto até 40s, use 2–3 takes e no máximo cerca de 85 palavras faladas; para Stories/Storytelling curto, use 1–2 takes. Em roteiros de cliente/negócio, inclua um CTA curto e coerente com o objetivo, salvo se o usuário pedir explicitamente sem CTA. Use cenas simples e graváveis e não invente atributos, provas ou diferenciais.`;
  };

  const isAssistantMetaQuestion = (text = "") => {
    const source = String(text || "").trim();
    if (!source) return false;
    const questionLike = source.includes("?")
      || /^(?:vc|você|voce|o agente|esse agente)\b/i.test(source)
      || /\b(?:como|consegue|pode|sabe|tem como)\b/i.test(source);
    const aboutAgentBehavior = /\b(?:aprend\w*|mem[oó]ria|auto[ -]?atualiz\w*|configura[cç][aã]o|prompt|seu m[eé]todo|sua forma|seu jeito|como (?:voc[eê]|vc) funciona|guardar?\s+orienta[cç][aã]o)\b/i.test(source);
    return questionLike && aboutAgentBehavior;
  };

  const isRejectedRevisionRequest = (text = "") => /(?:não gostei|nao gostei|péssim|pessim|tá ruim|ta ruim|ficou ruim|refaz|refaça|refaca|faz outra|faça outra|faca outra|gera outra|gere outra|atualiza|atualize|altera|alterar|troca|troque|muda|mude|melhora|melhore|reescreve|reescreva|mais humano|mais curta|mais curto|fora de posicionamento|sem noção|sem nocao)/i.test(String(text));

  const buildRejectedRevisionHistory = (apiBase = [], revisionPlan = { preserved: [], targets: [], replacements: [], updates: [] }) => {
    const contextPrefix = getContextMessage();
    const recentUserMessages = apiBase
      .filter((message) => message.role === "user")
      .slice(-12);
    const userBrief = recentUserMessages
      .map((message, index) => `Instrução do usuário ${index + 1}: ${message.content}`)
      .join("\n\n");
    const currentPackageText = draftPackage.length ? roteiroPackageToText(draftPackage) : "";
    const formatNumbers = (numbers = [], fallback = "nenhum") =>
      numbers.length ? numbers.map((number) => `V${number}`).join(", ") : fallback;
    const preserved = formatNumbers(revisionPlan.preserved || []);
    const replacements = formatNumbers(revisionPlan.replacements || []);
    const updates = formatNumbers(revisionPlan.updates || []);
    const uncategorizedTargets = (revisionPlan.targets || [])
      .filter((number) => !(revisionPlan.replacements || []).includes(number) && !(revisionPlan.updates || []).includes(number));
    const genericTargets = formatNumbers(uncategorizedTargets);
    const packageInstruction = packageMode && currentPackageText
      ? `\n\nPACOTE ATUAL EM REVISÃO:\n${currentPackageText}\n\nESTADO DE REVISÃO POR VÍDEO:\n- MANTER SEM ALTERAÇÃO: ${preserved}.\n- TROCAR DO ZERO: ${replacements}. Crie outra ideia/ângulo; não recicle título, gancho, estrutura ou frases da versão rejeitada.\n- ATUALIZAR: ${updates}. Preserve a ideia central que ainda serve, mas melhore gancho, desenvolvimento, clareza e CTA conforme as correções mais recentes.\n- REVISÃO GENÉRICA: ${genericTargets}.\n- A instrução MAIS RECENTE para cada vídeo sempre vence qualquer estado anterior.\n- Mesmo que apenas alguns vídeos mudem, devolva O PACOTE COMPLETO, com todos os vídeos na numeração original.\n- Nunca altere um vídeo marcado como MANTER.`
      : "";
    const content = `${contextPrefix ? `${contextPrefix}\n\n` : ""}HISTÓRICO RECENTE DE INSTRUÇÕES DO USUÁRIO (ORDEM CRONOLÓGICA):\n${userBrief}\n\nREGRA DE CONFLITO: se duas instruções se contradisserem, a instrução mais recente substitui a anterior. Não trate orientação revogada como válida.${packageInstruction}\n\nINSTRUÇÃO TÉCNICA DO SISTEMA:\nAs versões rejeitadas não devem ser recicladas. Diferencie TROCAR de ATUALIZAR. TROCAR exige ideia realmente nova; ATUALIZAR mantém o que funciona e melhora o que foi pedido. Preserve fatos e restrições ainda válidos, mas nunca deixe briefing antigo vencer uma correção explícita do usuário. Estruture cada vídeo em GANCHO → CONTEÚDO → CTA: o gancho interrompe o scroll e deixa o assunto claro; o conteúdo entrega valor/prova/benefício sem repetição; o CTA deve ser curto e coerente com o objetivo, e se o usuário já pediu CTA nesta conversa, mantenha CTA nos roteiros seguintes até ele retirar essa preferência.`;
    return [{ role: "user", content }];
  };

  const handleSend = async ({ textOverride = "", revisionOverride = null, automatedMonthly = false, monthlyTargetCount = 0, retryFailed = false } = {}) => {
    const recovery = retryFailed ? failedSend : null;
    if (retryFailed && (!recovery || recovery.conversaId !== conversaId)) return;
    const text = String(recovery?.text || textOverride || input).trim();
    // Se a consulta falhou, o histórico anterior é desconhecido. Enviar agora
    // poderia duplicar uma geração ou perder o contexto do pacote existente.
    if (!text || loading || sendInFlightRef.current || loadingHistory || historyLoadError) return;
    if (configured === false && !healthError) {
      setError("A chave OpenAI não está configurada.");
      return;
    }

    let workingConversaId = conversaId;
    let workingConversa = conversa;
    if (!workingConversaId) {
      try {
        const created = await createNewConversa("roteiro", { clienteId, cicloId, pecaId });
        workingConversaId = created.id;
        workingConversa = created;
        setConversaId(created.id);
        setConversa(created);
        onConversaChange?.(created.id, created);
      } catch (createError) {
        setError(createError?.message || "Não foi possível iniciar o novo chat.");
        return;
      }
    }

    const newMessages = recovery?.newMessages || [...messages, { role: "user", content: text }];
    const userOrder = recovery?.userOrder ?? (msgOrder + 1);
    const attempt = recovery || {
      conversaId: workingConversaId, text, newMessages, userOrder, automatedMonthly, monthlyTargetCount,
      revisionOverride, retryable: true,
      jobId: `gerar_roteiro:${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
      persistedUserMessageId: "", persistedAssistantMessageId: "", responseText: "", initialMetadataSynced: false,
    };
    const monthlyAttempt = attempt.automatedMonthly;
    setFailedSend(null);
    setError("");
    if (!recovery && !textOverride) setInput("");
    setMessages(newMessages);
    if (!recovery) setMsgOrder(userOrder);
    sendInFlightRef.current = true;
    setLoading(true);
    let persistedUserMessageId = attempt.persistedUserMessageId;

    try {
      // Em uma retentativa, conferir o histórico evita duplicar um write que
      // tenha sido confirmado no servidor, mas perdeu a resposta no Safari.
      const persistAttemptMessage = async (role, content, ordem, idKey) => {
        if (attempt[idKey]) return { id: attempt[idKey] };
        if (recovery) {
          const stored = await loadMessages(workingConversaId);
          const existing = stored.find((msg) => msg.role === role
            && Number(msg.ordem) === Number(ordem) && String(msg.conteudo || "") === content);
          if (existing?.id) {
            attempt[idKey] = existing.id;
            return existing;
          }
        }
        const saved = await saveMessage(workingConversaId, role, content, ordem);
        if (!saved?.id) throw new Error("Não foi possível confirmar o salvamento da mensagem.");
        attempt[idKey] = saved.id;
        return saved;
      };
      // O pedido deve existir no servidor antes da IA; o título da conversa
      // é apenas metadado e não deve bloquear a geração quando houver 500.
      if (workingConversaId) {
        const savedUserMessage = await persistAttemptMessage("user", text, userOrder, "persistedUserMessageId");
        persistedUserMessageId = savedUserMessage?.id || "";
        if (!attempt.initialMetadataSynced) {
          try {
            const updated = await updateConversa(workingConversaId, text, { titulo: makeConversationTitle(text, "Novo roteiro") });
            attempt.initialMetadataSynced = true;
            setConversa((current) => ({ ...current, ...updated }));
            onConversaChange?.(workingConversaId, updated);
          } catch (metadataError) {
            console.warn("Falha transitória ao atualizar metadados do chat", safeErrorLog(metadataError, "Metadados de roteiro indisponíveis."));
          }
        }
      }
      const apiBase = newMessages.filter((m, i) => !(i === 0 && m === WELCOME_MESSAGE));
      const contextPrefix = getContextMessage();
      const continuationRequest = packageMode && draftPackage.length > 0 && /\b(outros|outras|demais|restantes)\b/i.test(text);
      const assistantMetaQuestion = !revisionOverride && isAssistantMetaQuestion(text);
      const isRevisionRequest = !assistantMetaQuestion
        && (Boolean(revisionOverride) || isRejectedRevisionRequest(text) || continuationRequest);
      const detectedPlan = revisionOverride || resolveRevisionTargets(text, draftPackage);
      const historicalRevision = revisionOverride ? null : deriveRevisionState(apiBase, draftPackage);
      const allPackageNumbers = draftPackage.map((video, index) => roteiroVideoNumber(video, index));
      const preserved = revisionOverride
        ? [...(detectedPlan.preserved || [])]
        : [...(historicalRevision?.preserved || [])];

      let replacements = revisionOverride ? [...(revisionOverride.replacements || [])] : [...(historicalRevision?.replacements || [])];
      let updates = revisionOverride ? [...(revisionOverride.updates || [])] : [...(historicalRevision?.updates || [])];
      let targets = revisionOverride
        ? [...(detectedPlan.targets || [])]
        : [...(historicalRevision?.targets || [])];

      if (!targets.length && detectedPlan.targets?.length) {
        targets = detectedPlan.targets.filter((number) => !preserved.includes(number));
        replacements = [...(detectedPlan.replacements || [])];
        updates = [...(detectedPlan.updates || [])];
      }
      if (!targets.length && isRevisionRequest && packageMode && draftPackage.length) {
        targets = allPackageNumbers.filter((number) => !preserved.includes(number));
      }
      if (targets.length && !replacements.length && !updates.length && !revisionOverride) {
        const replaceLike = /(?:não gostei|nao gostei|refaz|refaça|refaca|faz outra|faça outra|faca outra|gera outra|gere outra|troca|troque|substitu|muda|mude)/i.test(text);
        if (replaceLike) replacements = [...targets];
        else updates = [...targets];
      }

      const revisionPlan = {
        preserved,
        targets: [...new Set(targets)].filter((number) => !preserved.includes(number)),
        replacements: [...new Set(replacements)].filter((number) => !preserved.includes(number)),
        updates: [...new Set(updates)].filter((number) => !preserved.includes(number)),
      };
      if (packageMode && isRevisionRequest) {
        setPreservedPackageNumbers(preserved);
      }
      if (packageMode && isRevisionRequest && packageApproved) {
        setApprovedPackage([]);
        setApprovedPackageMessageId("");
      }

      const strongNewGenerationIntent = hasStrongNewGenerationIntent(text);
      const isNewGeneration = !revisionOverride && strongNewGenerationIntent && !(packageMode && isRevisionRequest && draftPackage.length > 0);
      const shouldCreateGeneration = isNewGeneration || (!isRevisionRequest && generationHistory.length === 0);

      // Nova leva realmente começa do zero. Revisão parcial recebe o pacote atual e
      // instruções explícitas sobre o que preservar/substituir.
      const historyForAPI = attempt.historyForAPI || (isNewGeneration
        ? [{ role: "user", content: buildCleanGenerationMessage(text) }]
        : isRevisionRequest
          ? buildRejectedRevisionHistory(apiBase, revisionPlan)
          : apiBase.map((m, i) => {
              let content = m.content;
              if (m.role === "user" && i === 0 && contextPrefix) {
                content = `${contextPrefix}\n\n${content}`;
              }
              if (m.role === "user" && i === apiBase.length - 1) {
                content += "\n\nINSTRUÇÃO TÉCNICA DO SISTEMA:\nA mensagem acima é a solicitação ATUAL e tem prioridade sobre o rumo da resposta anterior. Responda diretamente a ela. Não gere, reescreva nem repita roteiros a menos que esta mensagem atual peça isso explicitamente. Se for uma pergunta sobre seu funcionamento, memória, método ou configuração, responda em texto conversacional e não gere roteiros.";
              }
              return { role: m.role, content };
            }));
      attempt.historyForAPI = historyForAPI;
      const responseText = attempt.responseText || normalizeAIContent(await sendMessageToAgent(historyForAPI, { jobId: attempt.jobId }));
      attempt.responseText = responseText;
      const parsed = parseAgentResponse(responseText);

      if (parsed.type === "roteiros") {
        const data = parsed.data;
        const incomingIdeas = Array.isArray(data.ideias) ? data.ideias.slice(0, automatedMonthly && monthlyTargetCount > 0 ? monthlyTargetCount : undefined) : [];
        const nextPackage = packageMode
          ? (isRevisionRequest ? mergeRoteiroPackage(draftPackage, incomingIdeas, revisionPlan.targets) : incomingIdeas)
          : incomingIdeas;
        setRoteiros(nextPackage);
        setBriefing(data.resumo_briefing || "");
        if (packageMode && nextPackage.length) {
          setDraftPackage(nextPackage);
          setApprovedPackage([]);
          setApprovedPackageMessageId("");
          if (isNewGeneration) setPreservedPackageNumbers([]);
        }

        if (pecaId) {
          saveRoteiros(pecaId, data);
          try {
            // Em modo de entregável, salva somente no próprio entregável.
            // Associação em lote do ciclo só ocorre após aprovação explícita do pacote.
            unwrapCommandResult(await salvarRoteirosGeradosPeca(pecaId, data, workingConversaId));
          } catch (e) {
            console.error("Erro ao salvar/sincronizar roteiros no backend", safeErrorLog(e, "Persistencia de roteiros indisponivel."));
          }
          onRoteirosSalvos?.(data);
        }

        const assistantContent = packageMode && nextPackage.length
          ? roteiroPackageToText(nextPackage)
          : normalizeAIContent(responseText);
        const aiOrder = userOrder + 1;
        setMsgOrder(aiOrder);
        setMessages([...newMessages, { role: "assistant", content: assistantContent }]);
        if (workingConversaId) {
          const savedAssistantMessage = await persistAttemptMessage("assistant", assistantContent, aiOrder, "persistedAssistantMessageId");
          let nextGenerationHistory = generationHistory;
          if (shouldCreateGeneration && nextPackage.length > 0) {
            const registered = await registerRoteiroGeneration({
              conversa: {
                id: workingConversaId,
                cliente_id: workingConversa?.cliente_id || clienteId || "",
                ciclo_mensal_id: workingConversa?.ciclo_mensal_id || cicloId || "",
                peca_conteudo_id: workingConversa?.peca_conteudo_id || pecaId || "",
              },
              quantidade: nextPackage.length,
              videos: nextPackage,
              userMessageId: persistedUserMessageId,
              assistantMessageId: savedAssistantMessage?.id || "",
            });
            nextGenerationHistory = registered.generations;
            setGenerationHistory(nextGenerationHistory);
            if (registered.created && packageMode) onRoteirosSalvos?.();
          } else if (isRevisionRequest && generationHistory.length > 0) {
            const revised = await registerLatestRoteiroRevision(workingConversaId);
            nextGenerationHistory = revised.generations;
            setGenerationHistory(nextGenerationHistory);
          }
          const currentTotal = packageMode
            ? nextPackage.length
            : totalRoteirosFromGenerations(nextGenerationHistory)
              || Number(workingConversa?.quantidade_roteiros || 0)
              || Number(nextPackage.length || 0);
          const updated = await updateConversa(workingConversaId, assistantContent, {
            possui_roteiros: true,
            quantidade_roteiros: currentTotal,
          });
          setConversa((current) => ({ ...current, ...updated }));
          onConversaChange?.(conversaId, updated);
        }
      } else {
        const parsedTextVideos = parseRoteirosFromText(responseText).slice(0, automatedMonthly && monthlyTargetCount > 0 ? monthlyTargetCount : undefined);
        const nextPackage = packageMode && parsedTextVideos.length > 0
          ? (isRevisionRequest ? mergeRoteiroPackage(draftPackage, parsedTextVideos, revisionPlan.targets) : parsedTextVideos)
          : parsedTextVideos;
        const assistantContent = packageMode && nextPackage.length > 0
          ? roteiroPackageToText(nextPackage)
          : responseText;

        if (packageMode && nextPackage.length > 0) {
          setDraftPackage(nextPackage);
          setApprovedPackage([]);
          setApprovedPackageMessageId("");
          if (isNewGeneration) setPreservedPackageNumbers([]);
        }

        const aiOrder = userOrder + 1;
        setMsgOrder(aiOrder);
        setMessages([...newMessages, { role: "assistant", content: assistantContent }]);
        if (conversaId) {
          const isRoteiro = nextPackage.length > 0 || assistantContent.includes("**Vídeo") || assistantContent.includes("**Take");
          const savedAssistantMessage = await persistAttemptMessage("assistant", assistantContent, aiOrder, "persistedAssistantMessageId");
          let nextGenerationHistory = generationHistory;
          if (shouldCreateGeneration && nextPackage.length > 0) {
            const registered = await registerRoteiroGeneration({
              conversa: {
                id: workingConversaId,
                cliente_id: workingConversa?.cliente_id || clienteId || "",
                ciclo_mensal_id: workingConversa?.ciclo_mensal_id || cicloId || "",
                peca_conteudo_id: workingConversa?.peca_conteudo_id || pecaId || "",
              },
              quantidade: nextPackage.length,
              videos: nextPackage,
              userMessageId: persistedUserMessageId,
              assistantMessageId: savedAssistantMessage?.id || "",
            });
            nextGenerationHistory = registered.generations;
            setGenerationHistory(nextGenerationHistory);
            if (registered.created && packageMode) onRoteirosSalvos?.();
          } else if (isRoteiro && isRevisionRequest && generationHistory.length > 0) {
            const revised = await registerLatestRoteiroRevision(workingConversaId);
            nextGenerationHistory = revised.generations;
            setGenerationHistory(nextGenerationHistory);
          }
          const currentTotal = packageMode && nextPackage.length > 0
            ? nextPackage.length
            : totalRoteirosFromGenerations(nextGenerationHistory)
              || Number(workingConversa?.quantidade_roteiros || 0)
              || Number(nextPackage.length || 0);
          const updated = await updateConversa(workingConversaId, assistantContent, isRoteiro ? {
            possui_roteiros: true,
            quantidade_roteiros: currentTotal,
          } : {});
          setConversa((current) => ({ ...current, ...updated }));
          onConversaChange?.(conversaId, updated);
        }
      }
    } catch (err) {
      const status = Number(err?.status ?? err?.response?.status ?? 0);
      const errorCode = String(err?.code || err?.response?.data?.code || "");
      const quotaExhausted = errorCode === "OPENAI_INSUFFICIENT_QUOTA";
      const canResume = attempt.retryable && !quotaExhausted && (status === 0 || status === 408 || status === 429 || status >= 500);
      setFailedSend(canResume ? attempt : null);
      const message = quotaExhausted
        ? "A API OpenAI está sem saldo ou limite de faturamento. Confira a cobrança antes de tentar novamente."
        : status === 429
          ? "O servidor atingiu o limite de requisições (429). Aguarde um momento e retome a geração."
          : (status >= 500 ? "O servidor não conseguiu concluir a operação. Retome quando estabilizar." : err?.message || "Erro ao gerar roteiros.");
      setError(canResume ? `${message} Seu pedido está preservado nesta tela.` : message);
      if (!canResume && !textOverride) setInput(text);
    } finally {
      sendInFlightRef.current = false;
      setLoading(false);
      if (monthlyAttempt) onMonthlyRequestFinished?.();
    }
  };

  useEffect(() => {
    const request = monthlyGenerationRequest;
    if (!request?.id || request.id === lastMonthlyRequestRef.current) return;
    if (!conversaId || loadingHistory || historyLoadError || (configured === null && !healthError) || loading) return;
    if (request.conversaId !== conversaId ||
      request.clientId !== conversa?.cliente_id ||
      request.cycleId !== conversa?.ciclo_mensal_id ||
      Boolean(conversa?.peca_conteudo_id)) {
      lastMonthlyRequestRef.current = request.id;
      setError("A conversa não está vinculada ao ciclo esperado. A geração foi interrompida para proteger os dados.");
      onMonthlyRequestFinished?.();
      return;
    }
    lastMonthlyRequestRef.current = request.id;
    if (configured === false && !healthError) {
      setError("Configure a chave OpenAI antes de gerar os roteiros do período.");
      onMonthlyRequestFinished?.();
      return;
    }
    void handleSend({
      textOverride: request.prompt,
      automatedMonthly: true,
      monthlyTargetCount: request.count,
    });
  }, [monthlyGenerationRequest, conversaId, conversa?.cliente_id, conversa?.ciclo_mensal_id,
    conversa?.peca_conteudo_id, loadingHistory, historyLoadError, configured, healthError, loading]);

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
            console.error("Erro ao atualizar/sincronizar roteiros no backend", safeErrorLog(e, "Atualizacao de roteiros indisponivel."));
          }
        }
        if (conversaId && generationHistory.length > 0) {
          const revisedGeneration = await registerLatestRoteiroRevision(conversaId);
          setGenerationHistory(revisedGeneration.generations);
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
      setGenerationHistory([]);
      setDraftPackage([]);
      setApprovedPackage([]);
      setApprovedPackageMessageId("");
      setPreservedPackageNumbers([]);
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

  // A última versão em texto é a fonte editável e também alimenta os PDFs revisados.
  const roteiroTextMessages = messages.filter((m) => {
    if (m.role !== "assistant") return false;
    const content = normalizeAIContent(m.content);
    const hasVideo = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:V[ÍI]DEO|Vídeo|Video)\s*\d+/i.test(content);
    const hasTake = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?Take\s*1\s*:?/i.test(content);
    return hasVideo && hasTake;
  });
  const hasTextRoteiros = roteiroTextMessages.length > 0;
  const lastRoteiroText = roteiroTextMessages.at(-1)?.content || "";

  const openRoteiroEditor = () => {
    setRoteiroDraft(normalizeAIContent(lastRoteiroText));
    setRoteiroEditorError("");
    setRoteiroEditorOpen(true);
  };

  const handleSaveRoteiroRevision = async () => {
    const revised = String(roteiroDraft || "").trim();
    if (!revised) {
      setRoteiroEditorError("O roteiro não pode ficar vazio.");
      return;
    }
    const parsed = parseRoteirosFromText(revised);
    if (!parsed.length || parsed.some((video) => !Array.isArray(video.takes) || video.takes.length === 0)) {
      setRoteiroEditorError("Mantenha pelo menos um bloco de Vídeo com Take 1. Você pode editar falas, cenas, gancho, legenda e CTA livremente.");
      return;
    }
    if (!conversaId) {
      setRoteiroEditorError("Não foi possível identificar a conversa para salvar esta revisão.");
      return;
    }

    const aiOrder = msgOrder + 1;
    const optimisticId = `roteiro-revision-pending-${Date.now()}`;
    const previousMsgOrder = msgOrder;
    const previousDraftPackage = draftPackage;
    const previousApprovedPackage = approvedPackage;
    const previousApprovedPackageMessageId = approvedPackageMessageId;
    const previousGenerationHistory = generationHistory;

    setSavingRevision(true);
    setRoteiroEditorError("");
    setMsgOrder(aiOrder);
    setMessages((prev) => [...prev, { id: optimisticId, role: "assistant", content: revised }]);
    if (packageMode) {
      setDraftPackage(parsed);
      setApprovedPackage([]);
      setApprovedPackageMessageId("");
    }
    setRoteiroEditorOpen(false);

    try {
      const saved = await saveMessage(conversaId, "assistant", revised, aiOrder);
      let nextGenerationHistory = generationHistory;
      if (generationHistory.length > 0) {
        const revisedGeneration = await registerLatestRoteiroRevision(conversaId);
        nextGenerationHistory = revisedGeneration.generations;
        setGenerationHistory(nextGenerationHistory);
      }
      const currentTotal = packageMode
        ? parsed.length
        : totalRoteirosFromGenerations(nextGenerationHistory)
          || Number(conversa?.quantidade_roteiros || 0)
          || Number(parsed.length || 0);
      const updated = await updateConversa(conversaId, revised, {
        possui_roteiros: true,
        quantidade_roteiros: currentTotal,
      });
      setMessages((prev) => prev.map((message) => message.id === optimisticId
        ? { ...message, id: saved?.id || optimisticId }
        : message));
      setConversa((current) => ({ ...current, ...updated }));
      onConversaChange?.(conversaId, updated);
      if (!packageMode) onRoteirosSalvos?.();
    } catch (revisionError) {
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      setMsgOrder(previousMsgOrder);
      setDraftPackage(previousDraftPackage);
      setApprovedPackage(previousApprovedPackage);
      setApprovedPackageMessageId(previousApprovedPackageMessageId);
      setGenerationHistory(previousGenerationHistory);
      setRoteiroEditorError(revisionError?.message || "Não foi possível salvar a versão revisada.");
      setRoteiroEditorOpen(true);
    } finally {
      setSavingRevision(false);
    }
  };

  const hasApiKey = configured === true || healthError;
  const expectedPackageQuantity = packageMode
    ? Number(generationHistory.at(-1)?.quantidade_roteiros || conversa?.quantidade_roteiros || draftPackage.length || 0)
    : 0;
  const packageComplete = Boolean(packageMode && draftPackage.length > 0
    && (!expectedPackageQuantity || draftPackage.length === expectedPackageQuantity));
  const packageApproved = Boolean(packageComplete && approvedPackage.length === draftPackage.length
    && JSON.stringify(approvedPackage) === JSON.stringify(draftPackage));
  const currentPackageText = draftPackage.length ? roteiroPackageToText(draftPackage) : "";
  const approvedPackageText = approvedPackage.length ? roteiroPackageToText(approvedPackage) : "";
  const latestPublishedGeneration = generationHistory.at(-1);
  const bothPdfsSaved = Boolean(latestPublishedGeneration?.drive_cliente_pdf_content_hash
    && latestPublishedGeneration?.drive_producao_pdf_content_hash
    && latestPublishedGeneration?.drive_cliente_pdf_url
    && latestPublishedGeneration?.drive_producao_pdf_url);
  const pendingPortalGeneration = [...generationHistory].reverse().find((item) =>
    item.aprovacao_cliente_status === "ajuste_solicitado"
    && String(item.ciclo_mensal_id || "") === String(conversa?.ciclo_mensal_id || cicloId || "")
    && String(item.peca_conteudo_id || "") === String(conversa?.peca_conteudo_id || pecaId || "")
  );
  const pendingPortalPlan = pendingPortalGeneration
    ? planPortalScriptRevision(pendingPortalGeneration.aprovacao_cliente_comentario, draftPackage)
    : null;
  const portalRevisionKey = pendingPortalGeneration
    ? `${pendingPortalGeneration.id}:${pendingPortalGeneration.ajuste_cliente_solicitado_em || ""}`
    : "";
  const portalNumbers = draftPackage.map((video, index) => roteiroVideoNumber(video, index));
  const portalTargets = portalTargetOverride.key === portalRevisionKey
    ? portalTargetOverride.targets.filter((number) => portalNumbers.includes(number))
    : (pendingPortalPlan?.targets || []);
  const effectivePortalPlan = pendingPortalPlan ? {
    ...pendingPortalPlan,
    targets: portalTargets,
    preserved: portalNumbers.filter((number) => !portalTargets.includes(number)),
    partial: portalTargets.length < portalNumbers.length,
  } : null;
  const portalRevisionWasGenerated = Boolean(pendingPortalGeneration?.ultima_revisao_em
    && pendingPortalGeneration?.ajuste_cliente_solicitado_em
    && Date.parse(pendingPortalGeneration.ultima_revisao_em) > Date.parse(pendingPortalGeneration.ajuste_cliente_solicitado_em));
  const portalRevisionIsLatest = pendingPortalGeneration?.id === generationHistory.at(-1)?.id;
  const canGeneratePortalRevision = Boolean(packageMode && effectivePortalPlan?.feedback && effectivePortalPlan.targets.length
    && portalRevisionIsLatest && !portalRevisionWasGenerated && configured && !loading && !loadingHistory);

  const conversationClientId = conversa?.cliente_id || "";
  const conversationCycleId = conversa?.ciclo_mensal_id || "";
  const conversationPieceId = conversa?.peca_conteudo_id || "";
  const resolvedCycle = ciclos.find((cycle) => cycle.id === conversationCycleId);
  const resolvedCycleName = cicloNome || cyclePeriodDisplay(resolvedCycle, {}, "numeric") || resolvedCycle?.nome_ciclo || "";

  useEffect(() => {
    if (!packageMode || !draftPackage.length) { setExpectedPdfHashes({}); return undefined; }
    let active = true;
    setDriveUploadStatus({});
    void Promise.all(["cliente", "producao"].map(async (role) => [role, await roteiroContentHash({
      videos: draftPackage, role, cycleName: resolvedCycleName, branding: companyBranding,
    })])).then((pairs) => {
      if (active) setExpectedPdfHashes(Object.fromEntries(pairs));
    }).catch(() => { if (active) setExpectedPdfHashes({}); });
    return () => { active = false; };
  }, [packageMode, currentPackageText, resolvedCycleName, companyBranding]);

  const handleApprovePackage = async () => {
    if (!packageMode || !draftPackage.length || approvalInFlightRef.current) return;
    if (!packageComplete) {
      toast.warning("O pacote ainda não está completo.");
      return;
    }
    const syncCycleId = conversationCycleId || cicloId;
    const syncClientId = conversationClientId || clienteId;
    if (!syncCycleId || !syncClientId || !conversaId) {
      toast.error("Identifique o cliente e o ciclo antes de aprovar.");
      return;
    }
    approvalInFlightRef.current = true;
    setApprovingPackage(true);
    try {
      setApprovalStage("Conferindo PDFs já salvos para esta revisão...");
      const generations = await listRoteiroGenerationsByConversation(conversaId);
      const latest = generations.at(-1);
      if (!latest?.id || (latest.ciclo_mensal_id && latest.ciclo_mensal_id !== syncCycleId)
        || (latest.cliente_id && latest.cliente_id !== syncClientId)) {
        throw new Error("A geração não está vinculada a este cliente e ciclo.");
      }
      const pdfClientName = clienteNome || clientes.find((item) => item.id === syncClientId)?.nome || "Cliente";
      const pdfOptions = { cycleName: resolvedCycleName, branding: companyBranding };
      const savedPdfs = {};
      const savedHashes = {};
      // Como em Entregáveis, um roteiro novo substitui o arquivo antigo.
      // Um PDF antigo SEM hash é sempre substituído: a data não prova que ele
      // contém a versão aprovada. Repetições idênticas reutilizam o novo PDF.
      for (const role of ["cliente", "producao"]) {
        const label = role === "cliente" ? "Cliente" : "Produção";
        const contentHash = await roteiroContentHash({
          videos: draftPackage, role, cycleName: resolvedCycleName, branding: companyBranding,
        });
        savedHashes[role] = contentHash;
        if (roteiroPdfMatchesApprovedContent(latest, role, contentHash)) {
          savedPdfs[role] = savedRoteiroPdf(latest, role);
          continue;
        }
        setApprovalStage(`Preparando PDF ${label}...`);
        const document = await buildRoteiroPackagePdf(
          currentPackageText, pdfClientName, canal, pdfOptions, role,
        );
        setApprovalStage(`Substituindo PDF ${label} no Drive...`);
        setDriveUploadStatus((current) => ({ ...current, [role]: { phase: "uploading" } }));
        try {
          savedPdfs[role] = await driveService.saveRoteiroPdf({
            blob: document.blob, fileName: document.fileName, fileRole: role,
            clienteId: syncClientId, cicloId: syncCycleId, conversaId,
            generationId: latest.id, replaceExisting: true, contentHash,
          });
        } catch (uploadError) {
          // A resposta HTTP pode falhar depois de o Drive concluir o PATCH.
          // Conferir o próprio registro antes de tentar criar outro arquivo.
          const refreshed = (await listRoteiroGenerationsByConversation(conversaId))
            .find((item) => item.id === latest.id);
          if (!roteiroPdfMatchesApprovedContent(refreshed, role, contentHash)) {
            setDriveUploadStatus((current) => ({ ...current, [role]: { phase: "error" } }));
            throw uploadError;
          }
          savedPdfs[role] = savedRoteiroPdf(refreshed, role);
        }
        setDriveUploadStatus((current) => ({ ...current, [role]: {
          phase: "saved", url: savedPdfs[role].webViewLink, savedAt: savedPdfs[role].savedAt,
        } }));
      }
      if (!savedPdfs.cliente?.fileId || !savedPdfs.producao?.fileId) {
        throw new Error("Os dois arquivos precisam estar vinculados à geração antes da aprovação.");
      }
      // O Portal do Cliente consome diretamente RoteiroGeracao.drive_cliente_pdf_url.
      // A aprovação interna só depende desse vínculo e do marcador no histórico,
      // não da fila RoteiroPublicacaoJob nem da existência de entregáveis.
      setApprovalStage("Confirmando aprovação no histórico...");
      const storedMessages = await loadMessages(conversaId);
      const existing = latestPackageApproval(storedMessages);
      const sameApprovedPackage = JSON.stringify(existing?.approval?.videos || []) === JSON.stringify(draftPackage);
      const marker = sameApprovedPackage ? null : makePackageApprovalMarker({
        videos: draftPackage, sourceMessageId: latest.mensagem_assistente_id || "",
      });
      const nextOrder = Math.max(msgOrder, ...(storedMessages || []).map((message) => Number(message?.ordem || 0))) + 1;
      const savedMarker = marker
        ? await saveMessage(conversaId, "system", marker, nextOrder)
        : existing?.message;
      const approvedSourceId = latest.mensagem_assistente_id || savedMarker?.id || "";
      setApprovedPackage(JSON.parse(JSON.stringify(draftPackage)));
      setApprovedPackageMessageId(approvedSourceId);
      // Atualização local só com PDFs confirmados pelo backend: não depender
      // de nova consulta potencialmente atrasada para exibir a aprovação.
      setGenerationHistory((current) => current.map((generation) => generation.id === latest.id ? {
        ...generation,
        drive_cliente_pdf_file_id: savedPdfs.cliente.fileId,
        drive_cliente_pdf_url: savedPdfs.cliente.webViewLink,
        drive_cliente_pdf_content_hash: savedHashes.cliente,
        drive_producao_pdf_file_id: savedPdfs.producao.fileId,
        drive_producao_pdf_url: savedPdfs.producao.webViewLink,
        drive_producao_pdf_content_hash: savedHashes.producao,
      } : generation));
      setPreservedPackageNumbers([]);
      if (marker) setMsgOrder(nextOrder);
      setApprovalStage("");
      toast.success(`Pacote aprovado: ${draftPackage.length} roteiros. PDFs novos vinculados no Drive e disponíveis no Portal.`);
      const replacementWarnings = [savedPdfs.cliente?.replacementWarning, savedPdfs.producao?.replacementWarning].filter(Boolean);
      if (replacementWarnings.length) toast.warning("O novo arquivo foi publicado, mas um PDF anterior ainda precisa ser arquivado.", {
        description: replacementWarnings.join(" "),
      });

      // Metadados da conversa sao complementares. A sincronizacao dos
      // entregaveis aguarda a aprovacao definitiva no Portal.
      try {
        const updated = await updateConversa(conversaId, `Pacote final aprovado com ${draftPackage.length} roteiro(s).`, {
          possui_roteiros: true, quantidade_roteiros: draftPackage.length,
        });
        setConversa((current) => ({ ...current, ...updated }));
        onConversaChange?.(conversaId, updated);
      } catch (metadataError) {
        console.warn("A aprovação foi salva, mas os metadados da conversa precisam ser sincronizados.", safeErrorLog(metadataError, "Metadados pendentes."));
      }
      // A aprovacao interna apenas disponibiliza os PDFs no Portal.
      // A sincronizacao seletiva roda no backend apos o aceite do cliente.
      onRoteirosSalvos?.();
    } catch (approvalError) {
      toast.error(approvalError?.message || "Não foi possível confirmar a aprovação.", {
        description: "Se o arquivo novo tiver sido registrado, a próxima tentativa o reutilizará. Se não, tentará substituir a versão antiga.",
        duration: 9000,
      });
    } finally {
      setApprovalStage("");
      approvalInFlightRef.current = false;
      setApprovingPackage(false);
    }
  };

  const pdfPreviewOptions = {
    clientName: clienteNome || clientes.find((client) => client.id === conversationClientId)?.nome || clientes.find((client) => client.id === conversationClientId)?.nome_fantasia || "",
    branding: companyBranding,
    cycleName: resolvedCycleName,
    driveSave: conversaId ? {
      clienteId: conversationClientId,
      cycleId: conversationCycleId,
      pieceId: conversationPieceId,
      clients: clientes,
      cycles: ciclos,
      pieces: pecas,
      existingUrl: conversa?.drive_pdf_url || "",
      onEnsure: ({ clienteId: selectedClientId, cycleId: selectedCycleId }) => {
        const selectedCycle = ciclos.find((cycle) => cycle.id === selectedCycleId);
        return ensureDriveStructure.mutateAsync({
          clienteId: selectedClientId,
          cicloId: selectedCycleId,
          mesReferencia: selectedCycle?.mes_referencia,
        });
      },
      onSave: async (blob, selectedContext) => {
        const selectedClientId = selectedContext?.clienteId || "";
        const selectedCycleId = selectedContext?.cycleId || "";
        const selectedPieceId = selectedContext?.pieceId || conversationPieceId || pecaId || "";
        if (!selectedClientId || !selectedCycleId) {
          throw new Error("Selecione cliente e ciclo para salvar no Drive.");
        }
        const associated = await associateConversaContext(conversaId, {
          clienteId: selectedClientId,
          cicloId: selectedCycleId,
          pecaId: selectedPieceId,
        });
        const current = { ...conversa, ...associated };
        setConversa(current);
        onConversaChange?.(current.id, current);
        const contextualizedGenerations = await associateRoteiroGenerationContext(conversaId, {
          clienteId: selectedClientId,
          cicloId: selectedCycleId,
          pecaId: selectedPieceId,
        });
        if (contextualizedGenerations.length > 0) setGenerationHistory(contextualizedGenerations);
        const latestGenerationId = generationHistory.at(-1)?.id || contextualizedGenerations.at(-1)?.id || "";
        const result = await driveService.saveRoteiroPdf({
          blob,
          clienteId: selectedClientId,
          cicloId: selectedCycleId,
          conversaId,
          pecaId: selectedPieceId || undefined,
          generationId: latestGenerationId || undefined,
          fileName: selectedContext?.fileName || undefined,
          fileRole: selectedContext?.fileRole || undefined,
        });

        // O backend já persistiu o arquivo, a conversa e a geração antes de
        // responder. Falhas posteriores de sincronização não podem anunciar que
        // o upload falhou nem incentivar uma nova tentativa desnecessária.
        setConversa((value) => ({
          ...value,
          drive_pdf_file_id: result.fileId,
          drive_pdf_url: result.webViewLink,
          drive_pdf_saved_at: result.savedAt,
        }));

        const warnings = [];
        if (packageMode && selectedContext?.fileRole === "producao") {
          try {
            await vincularPdfProducaoRoteiroAoPacote(selectedCycleId, conversaId, result);
            onRoteirosSalvos?.();
          } catch (linkError) {
            console.error("PDF salvo, mas houve falha no vínculo de produção", safeErrorLog(linkError, "Vinculo de producao pendente."));
            warnings.push("Arquivo salvo; confira a associação com os entregáveis.");
          }
        }
        try {
          const linkedPdf = await linkLatestRoteiroGenerationPdf(conversaId, result, selectedContext?.fileRole || "cliente");
          if (linkedPdf.generations.length > 0) setGenerationHistory(linkedPdf.generations);
        } catch (linkError) {
          console.error("PDF salvo, mas houve falha na atualização local do histórico", safeErrorLog(linkError, "Atualizacao do historico pendente."));
          warnings.push("Arquivo salvo; recarregue o histórico para conferir o vínculo.");
        }
        // Salvar PDF não altera títulos/legendas.
        return { ...result, titleSync: null, titleSyncWarning: warnings.join(" ") };
      },
    } : undefined,
  };
  const draftPdfPreviewOptions = { ...pdfPreviewOptions, driveSave: undefined };

  // Ajustes acontecem na mesma conversa: focar o campo não cria geração nem altera aprovação.
  const focusRevisionComposer = () => {
    const composer = textareaRef.current;
    if (!composer) return;
    composer.scrollIntoView?.({ behavior: "smooth", block: "center" });
    composer.focus({ preventScroll: true });
  };

  return (
    <div className="os-ai-chat-shell flex h-full w-full min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
      {/* Header */}
      {showHeader && (
        <div className="os-ai-chat-header flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AIAssistantAvatar />
            <div>
              <h2 className="font-black text-foreground">Assistente de Roteiros IA</h2>
              <p className="text-xs text-muted-foreground">
                {[clienteNome, cicloNome, pecaNome].filter(Boolean).join(" · ") || "Conversa avulsa"}
              </p>
            </div>
          </div>
          <div className="os-ai-chat-header-actions os-ai-action-strip flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            {/* PDF export — formato texto (novo) */}
            {!packageMode && hasTextRoteiros && (
              <>
                <button type="button" onClick={openRoteiroEditor}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-next-cyan/25 bg-next-cyan/10 px-2.5 text-[11px] font-semibold text-next-cyan hover:bg-next-cyan/15">
                  <Pencil className="h-3.5 w-3.5" /> Editar roteiro
                </button>
                <button type="button"
                  onClick={() => exportPDFCliente(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-[11px] font-semibold text-foreground hover:bg-secondary/80">
                  <Printer className="h-3.5 w-3.5" /> PDF Cliente
                </button>
                <button type="button"
                  onClick={() => exportPDFVideomaker(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-next-pink px-2.5 text-[11px] font-semibold text-white hover:bg-next-pink/90">
                  <Printer className="h-3.5 w-3.5" /> PDF Produção
                </button>
              </>
            )}
            {/* PDF export — formato JSON estruturado (contexto de Peça) */}
            {!packageMode && roteiros && !hasTextRoteiros && (
              <>
                <button type="button" onClick={() => printRoteiroCliente(roteiros, briefing, pdfPreviewOptions)}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-[11px] font-semibold text-foreground hover:bg-secondary/80">
                  <Printer className="h-3.5 w-3.5" /> PDF Cliente
                </button>
                <button type="button" onClick={() => printRoteiroVideomaker(roteiros, briefing, pdfPreviewOptions)}
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-next-pink px-2.5 text-[11px] font-semibold text-white hover:bg-next-pink/90">
                  <Printer className="h-3.5 w-3.5" /> PDF Produção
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
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
                title="Nova conversa">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}


      {startupReady && configured === null && !healthError && (
        <div className="rounded-xl border border-border bg-secondary/50 px-4 py-3 text-xs text-muted-foreground">
          Verificando conexão com a IA...
        </div>
      )}
      {healthError && (
        <div role="status" className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-400">
          Não foi possível verificar a conexão com a IA. Isso não significa que a chave esteja ausente.
          {conversaId && !historyLoadError ? " Você pode tentar enviar; a geração será confirmada pelo servidor." : ""}
        </div>
      )}
      {configured === false && !healthError && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-400">
          A chave OpenAI não está configurada.
        </div>
      )}

      {!showHeader && conversationHasClient && !packageMode ? (
        <div className="px-1 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">{clienteNome || "Cliente vinculado"}</span>
          {cicloNome ? ` · ${cicloNome}` : ""}
        </div>
      ) : null}

      {!showHeader && !loadingHistory && conversaId && !conversationHasClient && (
        <div className="px-1 text-xs text-muted-foreground">
          Conversa avulsa · vincule cliente e ciclo apenas ao salvar no Drive.
        </div>
      )}

      {packageMode && pendingPortalGeneration ? (
        <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.05] px-3 py-3" role="status">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-amber-200">Ajuste solicitado no Portal do Cliente</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-xs text-foreground/90">{pendingPortalPlan?.feedback || "O cliente solicitou um ajuste sem comentário disponível."}</p>
              {effectivePortalPlan?.targets.length ? (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Revisar: <strong className="text-next-pink">{effectivePortalPlan.targets.map((number) => `V${number}`).join(", ")}</strong>
                  {effectivePortalPlan.preserved.length ? <> · Preservar: <strong className="text-foreground">{effectivePortalPlan.preserved.map((number) => `V${number}`).join(", ")}</strong></> : null}
                  {!pendingPortalPlan.partial && portalTargetOverride.key !== portalRevisionKey ? " · Pedido sem vídeos específicos: revisão do pacote." : ""}
                </p>
              ) : null}
              {portalRevisionIsLatest && !portalRevisionWasGenerated && draftPackage.length ? (
                <div className="mt-3">
                  <p className="mb-1.5 text-[11px] text-muted-foreground">Confira a seleção: toque nos vídeos para marcar o que deve mudar.</p>
                  <div className="flex flex-wrap gap-1.5">
                    {draftPackage.map((video, index) => {
                      const number = roteiroVideoNumber(video, index);
                      const selected = portalTargets.includes(number);
                      return (
                        <button key={number} type="button" aria-pressed={selected}
                          onClick={() => setPortalTargetOverride({
                            key: portalRevisionKey,
                            targets: selected ? portalTargets.filter((item) => item !== number) : [...portalTargets, number],
                          })}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${selected ? "border-next-pink/35 bg-next-pink/10 text-next-pink" : "border-border bg-secondary/40 text-muted-foreground"}`}>
                          V{number} · {selected ? "Revisar" : "Preservar"}
                        </button>
                      );
                    })}
                  </div>
                  {portalTargetOverride.key === portalRevisionKey ? (
                    <button type="button" onClick={() => setPortalTargetOverride({ key: "", targets: [] })}
                      className="mt-1.5 text-[10px] text-muted-foreground underline underline-offset-2">Restaurar seleção automática</button>
                  ) : null}
                </div>
              ) : null}
              <p className="mt-2 text-[11px] text-muted-foreground">
                {portalRevisionWasGenerated
                  ? "Revisão gerada. Confira, aprove o pacote internamente e salve o PDF Cliente atualizado no Drive para liberar uma nova aprovação."
                  : !portalRevisionIsLatest
                    ? "Este pedido pertence a uma geração anterior à versão ativa. Abra a geração correta antes de revisá-la."
                    : !draftPackage.length
                      ? "Aguardando carregar os roteiros do pacote original para preservar os vídeos."
                      : "Confira os vídeos identificados. A IA só executa a revisão quando você confirmar."}
              </p>
            </div>
            {!portalRevisionWasGenerated ? (
              <button type="button"
                disabled={!canGeneratePortalRevision}
                onClick={() => void handleSend({
                  textOverride: portalScriptRevisionPrompt(effectivePortalPlan),
                  revisionOverride: { targets: effectivePortalPlan.targets, preserved: effectivePortalPlan.preserved, replacements: effectivePortalPlan.replacements || [], updates: effectivePortalPlan.updates || [] },
                })}
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-next-pink px-3 text-xs font-semibold text-white disabled:opacity-40">
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Pencil className="h-3.5 w-3.5" />}
                Gerar revisão solicitada
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {packageMode && draftPackage.length > 0 && (
        <div className={`os-roteiros-package relative rounded-lg border px-2.5 py-1.5 ${packageApproved && bothPdfsSaved ? "border-green-500/25 bg-green-500/[0.05]" : "border-next-pink/20 bg-card/90"}`}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {packageApproved && bothPdfsSaved
              ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green-400" />
              : <span className="h-2 w-2 shrink-0 rounded-full bg-next-pink" />}

            <p className="shrink-0 text-[11px] font-bold text-foreground sm:text-xs">
              {packageApproved ? (bothPdfsSaved ? "Pacote aprovado internamente" : "Pacote aprovado · PDF pendente") : "Pacote em revisão"}
            </p>

            <span className="min-w-0 flex-1 truncate text-[9px] text-muted-foreground sm:text-[10px]">
              {draftPackage.length}/{expectedPackageQuantity || draftPackage.length} roteiros
              {!packageApproved
                ? " · revise ou aprove"
                : bothPdfsSaved ? " · PDFs prontos · aguardando cliente" : " · PDFs pendentes"}
              {preservedPackageNumbers.length > 0 && !packageApproved
                ? ` · preservados ${preservedPackageNumbers.map((number) => `V${number}`).join(", ")}`
                : ""}
            </span>

            <div className="os-ai-compact-actions ml-auto inline-flex max-w-full flex-wrap items-center justify-end gap-1">
              {!packageApproved ? (
                <>
                  <button type="button" onClick={focusRevisionComposer} aria-label="Ajustar com IA"
                    className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-next-pink/30 bg-next-pink/10 px-2 text-[9px] font-semibold text-next-pink sm:text-[10px]">
                    <Pencil className="h-3 w-3" /> Ajustar
                  </button>
                  <button
                    type="button"
                    aria-label="Prévia PDF"
                    onClick={() => exportPDFVideomaker(currentPackageText, clienteNome, canal, draftPdfPreviewOptions)}
                    className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-border bg-secondary px-2 text-[9px] font-semibold text-foreground sm:text-[10px]"
                  >
                    <Eye className="h-3 w-3" /> Prévia
                  </button>
                  <button
                    type="button"
                    aria-label={`Aprovar ${draftPackage.length} ${draftPackage.length === 1 ? "roteiro" : "roteiros"}`}
                    onClick={() => void handleApprovePackage()}
                    disabled={!packageComplete || approvingPackage}
                    className="inline-flex h-7 items-center justify-center gap-1 rounded-md bg-next-pink px-2 text-[9px] font-semibold text-white disabled:opacity-40 sm:text-[10px]"
                  >
                    {approvingPackage ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                    {approvingPackage ? "Salvando..." : "Aprovar"}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={focusRevisionComposer} aria-label="Ajustar com IA"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-next-pink/30 bg-next-pink/10 px-2 text-[9px] font-semibold text-next-pink sm:text-[10px]">
                    <Pencil className="h-3 w-3" /> Ajustar
                  </button>
                  {!bothPdfsSaved ? (
                    <button type="button" onClick={() => void handleApprovePackage()} aria-label="Concluir publicação no Drive"
                      disabled={approvingPackage}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-next-pink px-2 text-[9px] font-semibold text-white disabled:opacity-40 sm:text-[10px]">
                      {approvingPackage ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                      {approvingPackage ? "Publicando..." : "Publicar"}
                    </button>
                  ) : null}
                </>
              )}

              {(generationHistory.length > 0 || approvingPackage) ? (
                <details className="os-roteiros-pdf-details relative">
                  <summary className="inline-flex h-7 cursor-pointer list-none items-center gap-1 rounded-md border border-border bg-secondary px-2 text-[9px] font-semibold text-foreground sm:text-[10px]">
                    PDFs
                    <span className={bothPdfsSaved ? "text-green-400" : "text-muted-foreground"}>
                      {bothPdfsSaved ? "✓" : "▾"}
                    </span>
                  </summary>
                  <div className="absolute right-0 top-[calc(100%+0.35rem)] z-30 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-2 shadow-2xl">
                    <RoteiroDriveStatus generation={latestPublishedGeneration} expectedHashes={expectedPdfHashes} status={driveUploadStatus} />
                    {!packageApproved ? (
                      <p className="mt-1 text-[9px] leading-relaxed text-muted-foreground">
                        Prévia não altera o Drive; aprovar publica a nova versão para o Portal.
                      </p>
                    ) : null}
                    {packageApproved ? (
                      <div className="mt-1 border-t border-border pt-1" title={approvedPackageMessageId || undefined}>
                        <MessageActions
                          content={approvedPackageText}
                          clienteNome={clienteNome}
                          canal={canal}
                          copiedId={copiedId}
                          msgId="approved-package"
                          onCopy={handleCopy}
                          pdfPreviewOptions={pdfPreviewOptions}
                        />
                      </div>
                    ) : null}
                  </div>
                </details>
              ) : null}
            </div>
          </div>

          {approvingPackage && approvalStage ? (
            <p role="status" aria-live="polite" className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-md border border-next-pink/20 bg-next-pink/5 px-2 py-1 text-[9px] text-next-pink">
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> {approvalStage}
            </p>
          ) : null}
        </div>
      )}

      {generationHistory.length > 0 && !packageMode && (
        <details className="os-roteiros-history shrink-0 overflow-hidden rounded-xl border border-border bg-card/80">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2">
            <span className="text-[11px] font-semibold text-foreground">{packageMode ? "Lotes do ciclo" : "Histórico"}</span>
            <span className="shrink-0 rounded-full border border-next-pink/25 bg-next-pink/10 px-2 py-0.5 text-[10px] font-bold text-next-pink">
              {totalRoteirosFromGenerations(generationHistory)} roteiros
            </span>
          </summary>
          <div className="border-t border-border px-3 pb-2 pt-1.5">
            <p className="text-[10px] text-muted-foreground">
              {packageMode
                ? "Cada leva fica separada; revisões atualizam somente o lote revisado."
                : "Cada geração soma; revisões não alteram o total."}
            </p>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
              {generationHistory.map((generation) => {
                const quantity = Number(generation.quantidade_roteiros || 0);
                const firstTitle = Array.isArray(generation.titulos) ? generation.titulos.find(Boolean) : "";
                return (
                  <div key={generation.id} className="min-w-[180px] rounded-lg border border-border bg-secondary/60 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-next-cyan">{packageMode ? "Lote" : "Geração"} {generation.numero_geracao}</span>
                      <span className="text-[11px] text-foreground">{quantity} {quantity === 1 ? "roteiro" : "roteiros"}</span>
                    </div>
                    {firstTitle ? <p className="mt-1 truncate text-[11px] text-muted-foreground" title={firstTitle}>{firstTitle}</p> : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                      {Number(generation.revisoes || 0) > 0 ? <span>{generation.revisoes} rev.</span> : <span>Original</span>}
                      {generation.drive_cliente_pdf_url ? <a href={generation.drive_cliente_pdf_url} target="_blank" rel="noreferrer" className="font-semibold text-next-pink hover:underline">PDF Cliente</a> : null}
                      {generation.drive_producao_pdf_url ? <a href={generation.drive_producao_pdf_url} target="_blank" rel="noreferrer" className="font-semibold text-next-cyan hover:underline">PDF Produção</a> : null}
                      {!generation.drive_cliente_pdf_url && !generation.drive_producao_pdf_url && generation.drive_pdf_url ? <a href={generation.drive_pdf_url} target="_blank" rel="noreferrer" className="font-semibold text-next-pink hover:underline">PDF no Drive</a> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </details>
      )}

      {!showHeader && !packageMode && hasTextRoteiros && (
        <div className="os-ai-current-version flex min-w-0 flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-card px-3 py-2">
          <span className="mr-auto text-xs text-muted-foreground">Versão atual do roteiro</span>
          <button type="button" onClick={openRoteiroEditor}
            className="flex items-center gap-1.5 rounded-lg border border-next-cyan/30 bg-next-cyan/10 px-2.5 py-1.5 text-xs font-semibold text-next-cyan">
            <Pencil className="h-3.5 w-3.5" /> Editar
          </button>
          <button type="button" onClick={() => exportPDFCliente(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 py-1.5 text-xs font-semibold text-foreground">
            <Printer className="h-3.5 w-3.5" /> PDF Cliente
          </button>
          <button type="button" onClick={() => exportPDFVideomaker(normalizeAIContent(lastRoteiroText), clienteNome, canal, pdfPreviewOptions)}
            className="flex items-center gap-1.5 rounded-lg bg-next-pink px-2.5 py-1.5 text-xs font-semibold text-white">
            <Printer className="h-3.5 w-3.5" /> PDF Produção
          </button>
        </div>
      )}

      {/* Chat box */}
      <div className="os-ai-chat flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl border border-border bg-card overflow-hidden">
        {/* Messages */}
        <div className="os-ai-chat-messages min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden space-y-3 px-3 py-4 sm:px-5">
          {loadingHistory && messages.length <= 1 && (
            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico...
            </div>
          )}
          {messages.length > visibleMessageCount && (
            <button type="button" className="mx-auto block rounded-full border border-border bg-secondary/70 px-3 py-1.5 text-[11px] font-semibold text-foreground hover:border-next-cyan/30" onClick={() => setVisibleMessageCount((count) => count + 12)}>
              Ver mensagens anteriores ({messages.length - visibleMessageCount})
            </button>
          )}
          {messages.slice(-visibleMessageCount).map((msg, i) => (
            <MessageBubble
              key={Math.max(0, messages.length - visibleMessageCount) + i}
              msg={msg === WELCOME_MESSAGE && linkedCycleWelcome
                ? { ...msg, content: linkedCycleWelcome }
                : msg}
              onCopy={handleCopy}
              copiedId={copiedId}
              msgId={Math.max(0, messages.length - visibleMessageCount) + i}
              clienteNome={clienteNome}
              canal={canal}
              pdfPreviewOptions={pdfPreviewOptions}
              compactRoteiros={packageMode && msg.role === "assistant"}
              showActions={!packageMode}
            />
          ))}
          {loading && <TypingIndicator />}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="os-ai-composer bg-card/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {error && (
            <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-red-400">
              <span>{error}</span>
              {historyLoadError && (
                <button type="button" className="rounded-lg border border-red-400/30 px-2.5 py-1.5 font-semibold text-red-200"
                  onClick={() => setHistoryRetry((value) => value + 1)}>
                  Recarregar conversa
                </button>
              )}
              {failedSend && !historyLoadError && !loading && (
                <button type="button" className="rounded-lg border border-red-400/30 px-2.5 py-1.5 font-semibold text-red-200"
                  onClick={() => void handleSend({ retryFailed: true })}>
                  Retomar geração
                </button>
              )}
            </div>
          )}
          <div className="os-ai-composer-row flex min-w-0 items-end gap-1 rounded-[1.65rem] border border-border bg-secondary/70 p-1.5 pl-2 shadow-sm transition focus-within:border-next-pink/40 focus-within:bg-secondary">
            <textarea
              ref={textareaRef}
              rows={1}
              aria-label="Mensagem para Roteiros IA"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={conversationError || historyLoadError ? "Tente novamente" :
                loadingHistory || conversationPending ? "Carregando..." :
                hasApiKey ? "Mensagem..." : "Configure IA"}
              disabled={!hasApiKey || loading || loadingHistory || historyLoadError}
              className="os-ai-composer-input min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2.5 text-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50"
            />
            <AudioTranscriptionButton compact disabled={!hasApiKey || loading || loadingHistory || historyLoadError} onTranscribed={(text) => setInput((current) => current ? `${current.trimEnd()} ${text}` : text)} />
            <button
              type="button"
              aria-label="Enviar mensagem"
              onClick={() => void handleSend()}
              disabled={!input.trim() || !hasApiKey || loading || loadingHistory || historyLoadError}
              className="os-ai-send-button flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-next-pink text-white transition hover:bg-next-pink/90 disabled:bg-foreground/10 disabled:text-muted-foreground disabled:opacity-100"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {roteiroEditorOpen && (
        <div className="os-modal-overlay fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6" onClick={() => !savingRevision && setRoteiroEditorOpen(false)}>
          <div className="os-modal-panel flex max-h-[calc(100dvh-2rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-3 sm:px-5">
              <div>
                <h3 className="font-black text-foreground">Editar versão do roteiro</h3>
                <p className="mt-1 text-xs text-muted-foreground">Edite falas, takes, cenas, gancho, legenda ou CTA. Ao salvar, a versão original permanece no histórico e a revisão passa a alimentar os PDFs.</p>
              </div>
              <button type="button" disabled={savingRevision} onClick={() => setRoteiroEditorOpen(false)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40" aria-label="Fechar editor">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              <textarea
                value={roteiroDraft}
                onChange={(event) => setRoteiroDraft(event.target.value)}
                className="min-h-[55dvh] w-full resize-y rounded-xl border border-border bg-background p-4 font-mono text-[12px] leading-5 text-foreground focus:border-next-cyan/50 focus:outline-none"
                spellCheck="true"
                aria-label="Conteúdo editável do roteiro"
              />
              {roteiroEditorError ? <p className="mt-2 text-xs text-red-400">{roteiroEditorError}</p> : null}
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Mantenha os títulos “Vídeo” e pelo menos “Take 1” para o PDF reconhecer a estrutura. CTA final: N/A é válido quando o conteúdo não precisa de chamada para ação.</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
              <button type="button" disabled={savingRevision} onClick={() => setRoteiroEditorOpen(false)} className="rounded-xl border border-border bg-secondary px-4 py-2 text-sm text-foreground disabled:opacity-40">Cancelar</button>
              <button type="button" disabled={savingRevision || !roteiroDraft.trim()} onClick={() => void handleSaveRoteiroRevision()} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
                {savingRevision ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {savingRevision ? "Salvando..." : "Salvar versão revisada"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Roteiros gerados */}
      {!packageMode && roteiros && roteiros.length > 0 && (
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