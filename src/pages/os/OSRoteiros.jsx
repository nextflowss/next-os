// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Menu, Plus, X } from "lucide-react";
import { RoteiroIAChat } from "@/features/os/roteiros/RoteiroIAChat";
import { findPendingPortalScriptInCycle } from "@/features/os/roteiros/roteiroGenerationHistory";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import { createNewConversa, getConversaById, getOrCreateConversa, loadMessages } from "@/features/os/roteiros/conversaIAService";
import { MobileChatDrawer } from "@/components/os/MobileChatDrawer";
import { useCiclosMensais, useClientes, usePecas, useTarefas } from "@/hooks/next-os/useNextOS";
import { roteiroGeracaoService } from "@/services/ia/roteiro-geracao.service";
import { authorizedDataService } from "@/services/access/access.service";
import { buildMonthlyRoteiroRequest, getMonthlyRoteiroPlan } from "@/features/os/roteiros/monthlyRoteiroPlan";
import { CycleRoteiroContextPanel } from "@/features/os/roteiros/CycleRoteiroContextPanel";
import { clientDisplayName } from "@/lib/client-display";
import useRoteiroDesktopViewport from "@/features/os/roteiros/useRoteiroDesktopViewport";
import { getAISessionScope, fetchAICached, getCachedAIValue, invalidateAICache } from "@/features/os/roteiros/aiHistoryCache";

const EMPTY_CONTEXT = { clienteId: "", cicloId: "", pecaId: "" };
const ACTIVE_CONVERSA_STORAGE_KEY = "nextos_roteiros_active_conversa_id";

function getStoredActiveConversaId() {
  const scope = getAISessionScope();
  if (!scope) return null;
  try { return window.localStorage.getItem(`${ACTIVE_CONVERSA_STORAGE_KEY}:${scope}`) || null; } catch { return null; }
}

function rememberActiveConversaId(id) {
  const scope = getAISessionScope();
  if (!scope) return;
  const key = `${ACTIVE_CONVERSA_STORAGE_KEY}:${scope}`;
  try {
    if (id) window.localStorage.setItem(key, id);
    else window.localStorage.removeItem(key);
  } catch {}
}

export default function OSRoteiros() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedConversaId = searchParams.get("conversa") || "";
  const requestedClienteId = searchParams.get("cliente") || "";
  const requestedCicloId = searchParams.get("ciclo") || "";
  const requestedPecaId = searchParams.get("peca") || "";
  const [activeConversaId, setActiveConversaId] = useState(() => requestedConversaId || (requestedClienteId || requestedCicloId || requestedPecaId ? null : getStoredActiveConversaId()));
  const [chatKey, setChatKey] = useState(0);           // Force remount on new chat / select
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const knownConversationLoadsRef = useRef(new Set());
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const desktopViewport = useRoteiroDesktopViewport();
  // Uma tarefa pode abrir um roteiro existente por URL. Preservar cliente/ciclo
  // já no primeiro render impede que o chat monte como "conversa avulsa".
  const [activeContext, setActiveContext] = useState(() => (
    requestedClienteId || requestedCicloId || requestedPecaId
      ? { clienteId: requestedClienteId, cicloId: requestedCicloId, pecaId: requestedPecaId }
      : EMPTY_CONTEXT
  ));
  const [creatingChat, setCreatingChat] = useState(false);
  const [newChatError, setNewChatError] = useState("");
  const [chatRetryAction, setChatRetryAction] = useState({ type: "route" });
  const [monthlyRequest, setMonthlyRequest] = useState(null);
  const [generationRefresh, setGenerationRefresh] = useState(0);
  const [routeRetry, setRouteRetry] = useState(0);
  const [contextRecoveryAttempt, setContextRecoveryAttempt] = useState(0);
  const [cycleGenerations, setCycleGenerations] = useState(() => {
    const cycleId = requestedCicloId || "";
    const rows = cycleId ? getCachedAIValue("cycle-generations", cycleId) : null;
    return { cycleId, rows: rows || [], loading: Boolean(cycleId && !rows), error: "", status: 0 };
  });
  const [recoveredCycle, setRecoveredCycle] = useState({ cycleId: "", record: null, error: "" });
  // Abrindo um chat avulso, o planejamento não precisa disputar a primeira
  // resposta com 4 listagens operacionais. Carregar só ao confirmar contexto.
  const needsCyclePlan = Boolean(activeContext.cicloId || requestedCicloId);
  const needsPiece = Boolean(activeContext.pecaId || requestedPecaId);
  const clientesQuery = useClientes(Boolean(activeContext.clienteId || needsCyclePlan || needsPiece));
  const ciclosQuery = useCiclosMensais(needsCyclePlan || needsPiece);
  const pecasQuery = usePecas(needsCyclePlan || needsPiece);
  const tarefasQuery = useTarefas(needsCyclePlan);
  const clientes = clientesQuery.data || [];
  const ciclos = ciclosQuery.data || [];
  const pecas = pecasQuery.data || [];
  const tarefas = tarefasQuery.data || [];

  const selectedCliente = clientes.find((item) => item.id === activeContext.clienteId);
  const selectedCiclo = ciclos.find((item) => item.id === activeContext.cicloId)
    || (recoveredCycle.cycleId === activeContext.cicloId ? recoveredCycle.record : null);

  // A lista de ciclos pode falhar por instabilidade momentanea. Recuperar
  // somente o ciclo conhecido, sem interpretar falha da lista como ausencia
  // de briefing e sem consultar/criar outro cliente ou conversa.
  useEffect(() => {
    const id = activeContext.cicloId;
    if (!id || ciclos.some((item) => item.id === id) || ciclosQuery.isLoading) return;
    let cancelled = false;
    void authorizedDataService.getRecord("CicloMensal", id)
      .then((record) => {
        if (!cancelled) setRecoveredCycle({ cycleId: id, record: record?.id === id ? record : null, error: "" });
      })
      .catch(() => {
        if (!cancelled) setRecoveredCycle({ cycleId: id, record: null, error: "Não foi possível recuperar os dados do ciclo." });
      });
    return () => { cancelled = true; };
  }, [activeContext.cicloId, ciclosQuery.isLoading, ciclosQuery.isError, routeRetry]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const cicloId = activeContext.cicloId;
    if (!cicloId) {
      setCycleGenerations({ cycleId: "", rows: [], loading: false, error: "", status: 0 });
      return undefined;
    }
    let cancelled = false;
    const cached = getCachedAIValue("cycle-generations", cicloId);
    setCycleGenerations((previous) => ({
      cycleId: cicloId, rows: cached || (previous.cycleId === cicloId ? previous.rows : []),
      loading: !cached, error: "", status: 0,
    }));
    void fetchAICached("cycle-generations", cicloId, () => roteiroGeracaoService.listByCycle(cicloId))
      .then((rows) => {
        if (!cancelled) setCycleGenerations({
          cycleId: cicloId, rows: Array.isArray(rows) ? rows : [], loading: false, error: "", status: 0,
        });
      })
      .catch((error) => {
        if (!cancelled) setCycleGenerations({
          cycleId: cicloId, rows: [], loading: false,
          error: error?.message || "Falha ao consultar o histórico dos roteiros.",
          status: Number(error?.status ?? error?.response?.status ?? 0),
        });
      });
    return () => { cancelled = true; };
  }, [activeContext.cicloId, generationRefresh]);

  const monthlyPlan = useMemo(
    () => getMonthlyRoteiroPlan({
      cicloId: activeContext.cicloId,
      pecas,
      tarefas,
      geracoes: cycleGenerations.cycleId === activeContext.cicloId ? cycleGenerations.rows : [],
    }),
    [activeContext.cicloId, pecas, tarefas, cycleGenerations]
  );
  const contextLoading = Boolean(activeContext.cicloId) && (
    clientesQuery.isLoading || (ciclosQuery.isLoading && !selectedCiclo) || pecasQuery.isLoading || tarefasQuery.isLoading ||
    cycleGenerations.loading || cycleGenerations.cycleId !== activeContext.cicloId
  );
  const contextError = [
    clientesQuery.isError, (ciclosQuery.isError && !selectedCiclo),
    pecasQuery.isError, tarefasQuery.isError,
  ].some(Boolean) || recoveredCycle.cycleId === activeContext.cicloId && recoveredCycle.error && !selectedCiclo
    ? "Não foi possível consultar todos os dados do ciclo." : cycleGenerations.error;
  const contextReady = Boolean(selectedCiclo) && !contextLoading && !contextError;

  // A recuperacao de leituras parciais precisa incluir consultas do React Query,
  // historico dos roteiros e fallback do ciclo. Nunca iniciar geracao automaticamente.
  useEffect(() => {
    if (!activeContext.cicloId || !contextError || contextRecoveryAttempt >= 2) return undefined;
    const retryable = (error) => {
      const status = Number(error?.status ?? error?.response?.status ?? 0);
      return status === 0 || status === 408 || status === 429 || status >= 500;
    };
    const retryClients = clientesQuery.isError && retryable(clientesQuery.error);
    const retryCycles = ciclosQuery.isError && retryable(ciclosQuery.error);
    const retryPieces = pecasQuery.isError && retryable(pecasQuery.error);
    const retryTasks = tarefasQuery.isError && retryable(tarefasQuery.error);
    const retryGenerations = Boolean(cycleGenerations.error)
      && retryable({ status: cycleGenerations.status });
    const retryRecoveredCycle = Boolean(recoveredCycle.error) && !selectedCiclo;
    if (![retryClients, retryCycles, retryPieces, retryTasks, retryGenerations, retryRecoveredCycle].some(Boolean)) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "hidden" || navigator.onLine === false) return;
      setContextRecoveryAttempt((value) => value + 1);
      if (retryGenerations) setGenerationRefresh((value) => value + 1);
      if (retryRecoveredCycle) setRouteRetry((value) => value + 1);
      // Somente leituras que falharam; nunca refazer todo o lote a cada tentativa.
      if (retryClients) void clientesQuery.refetch?.();
      if (retryCycles) void ciclosQuery.refetch?.();
      if (retryPieces) void pecasQuery.refetch?.();
      if (retryTasks) void tarefasQuery.refetch?.();
    }, (contextRecoveryAttempt + 1) * 5_000);
    return () => window.clearTimeout(timer);
  }, [
    activeContext.cicloId, contextRecoveryAttempt, contextError,
    clientesQuery.isError, ciclosQuery.isError, pecasQuery.isError, tarefasQuery.isError,
    cycleGenerations.error, cycleGenerations.status, recoveredCycle.error, selectedCiclo?.id,
  ]);

  useEffect(() => {
    // So zera o orcamento apos TODAS as leituras estarem confirmadas.
    // Durante uma retentativa, loading nao significa recuperacao concluida.
    if (contextReady && contextRecoveryAttempt) setContextRecoveryAttempt(0);
  }, [contextReady, contextRecoveryAttempt]);

  // No celular, o resumo do ciclo pode empurrar o chat para fora da primeira tela.
  // Leva o usuário à conversa atual sem criar uma conversa ou nova geração.
  const focusCurrentConversation = () => {
    const composer = document.querySelector(".os-roteiros-page .os-ai-composer-input");
    if (!composer) return;
    composer.scrollIntoView?.({ behavior: "smooth", block: "center" });
    composer.focus({ preventScroll: true });
  };

  const refreshGenerations = () => {
    setMonthlyRequest(null);
    if (activeContext.cicloId) void invalidateAICache("cycle-generations", activeContext.cicloId);
    setGenerationRefresh(value => value + 1);
    // O ciclo não mudou durante uma aprovação. Não refazer todas as leituras
    // do planejamento somente para atualizar links dos PDFs.
    if (needsCyclePlan || needsPiece) void pecasQuery.refetch?.();
  };

  useEffect(() => {
    if (!requestedConversaId || requestedConversaId === activeConversaId) return;
    void handleSelectConversa(requestedConversaId).then(() => {
      const next = new URLSearchParams(searchParams);
      next.delete("conversa");
      setSearchParams(next, { replace: true });
    });
  }, [requestedConversaId]);

  useEffect(() => {
    if (requestedConversaId || (!requestedClienteId && !requestedCicloId && !requestedPecaId)) return;
    let cancelled = false;
    const openContextualChat = async () => {
      setCreatingChat(true);
      setNewChatError("");
      setChatRetryAction({ type: "route" });
      try {
        const requestedPiece = requestedPecaId ? pecas.find((piece) => piece.id === requestedPecaId) : null;
        const resolvedCycleId = requestedCicloId || requestedPiece?.ciclo_mensal_id || "";
        const resolvedClientId = requestedClienteId
          || requestedPiece?.cliente_id
          || ciclos.find((cycle) => cycle.id === resolvedCycleId)?.cliente_id
          || "";
        const pending = resolvedCycleId
          ? await findPendingPortalScriptInCycle(resolvedCycleId, requestedPecaId).catch(() => null)
          : null;
        const pendingConversation = pending?.conversa_id
          ? await getConversaById(pending.conversa_id).catch(() => null)
          : null;
        const pendingMatchesContext = pendingConversation?.tipo === "roteiro"
          && pendingConversation?.status !== "excluida"
          && String(pendingConversation?.cliente_id || "") === resolvedClientId
          && String(pendingConversation?.ciclo_mensal_id || "") === resolvedCycleId
          && String(pendingConversation?.peca_conteudo_id || "") === requestedPecaId;
        const conversa = pendingMatchesContext
          ? pendingConversation
          : await getOrCreateConversa({ clienteId: resolvedClientId, cicloId: resolvedCycleId, pecaId: requestedPecaId });
        if (cancelled) return;
        setActiveContext(contextFromConversation(conversa));
        setActiveConversaId(conversa.id);
        rememberActiveConversaId(conversa.id);
        setChatKey((key) => key + 1);
        setSidebarRefresh((value) => value + 1);
        const next = new URLSearchParams(searchParams);
        next.delete("cliente");
        next.delete("ciclo");
        next.delete("peca");
        next.set("conversa", conversa.id);
        setSearchParams(next, { replace: true });
      } catch (error) {
        if (!cancelled) setNewChatError(error?.message || "Não foi possível abrir o Roteiros IA para este ciclo.");
      } finally {
        if (!cancelled) setCreatingChat(false);
      }
    };
    void openContextualChat();
    return () => { cancelled = true; };
  }, [requestedConversaId, requestedClienteId, requestedCicloId, requestedPecaId, routeRetry]); // eslint-disable-line react-hooks/exhaustive-deps

  const contextFromConversation = (conversa) => ({
    clienteId: conversa?.cliente_id || "",
    cicloId: conversa?.ciclo_mensal_id || "",
    pecaId: conversa?.peca_conteudo_id || "",
  });

  // Called by RoteiroIAChat when it creates or updates a conversa
  const handleConversaChange = (id, updatedConversation) => {
    // O primeiro retorno do chat só confirma os dados já lidos. Outras
    // alterações (título, aprovações, mensagens) atualizam a lista lateral.
    const firstRead = Boolean(id && updatedConversation && !knownConversationLoadsRef.current.has(id));
    if (id) knownConversationLoadsRef.current.add(id);
    if (!firstRead) setSidebarRefresh((r) => r + 1);
    if (id === null) {
      // Um novo chat dentro do mesmo fluxo não pode perder cliente/ciclo.
      setActiveConversaId(null);
      rememberActiveConversaId(null);
      setMonthlyRequest(null);
      setChatKey((k) => k + 1);
    } else {
      setNewChatError("");
      if (updatedConversation) setActiveContext(current => ({
        clienteId: updatedConversation.cliente_id ?? current.clienteId,
        cicloId: updatedConversation.ciclo_mensal_id ?? current.cicloId,
        pecaId: updatedConversation.peca_conteudo_id ?? current.pecaId,
      }));
      if (monthlyRequest && monthlyRequest.conversaId !== id) setMonthlyRequest(null);
      setActiveConversaId(id);
      rememberActiveConversaId(id);
    }
  };

  // Called by sidebar when user picks a conversa
  const handleSelectConversa = async (id) => {
    setChatRetryAction({ type: "select", id });
    setNewChatError("");
    setMonthlyRequest(null);
    try {
      // Reutiliza conversa recente; uma leitura invalida ou expirada consulta o servidor.
      // O retry do proprio chat continua disponivel apos falha transitória.
      const conversa = await fetchAICached("conversation", id, () => getConversaById(id));
      const nextContext = contextFromConversation(conversa);
      setActiveContext(nextContext);
      setActiveConversaId(id);
      rememberActiveConversaId(id);
      setChatKey((k) => k + 1);
      setMobileSidebarOpen(false);
    } catch (error) {
      setNewChatError(error?.message || "Não foi possível abrir o histórico desta conversa.");
    }
  };

  const handleNewChat = () => {
    if (creatingChat || monthlyRequest) return;
    setChatRetryAction({ type: "new" });
    const previousId = activeConversaId;
    const previousContext = activeContext;
    setCreatingChat(true);
    setNewChatError("");
    setMonthlyRequest(null);
    setActiveContext(previousContext);
    setActiveConversaId(null);
    rememberActiveConversaId(null);
    setChatKey((key) => key + 1);
    setMobileSidebarOpen(false);

    // Um novo chat permanece associado ao cliente, ciclo e entregável atuais.
    void createNewConversa("roteiro", previousContext)
      .then((conversa) => {
        setActiveContext(contextFromConversation(conversa));
        setActiveConversaId(conversa.id);
        rememberActiveConversaId(conversa.id);
        setSidebarRefresh((value) => value + 1);
        setChatKey((key) => key + 1);
        if (requestedConversaId) {
          const next = new URLSearchParams(searchParams);
          next.delete("conversa");
          setSearchParams(next, { replace: true });
        }
      })
      .catch((error) => {
        setNewChatError(error?.message || "Não foi possível criar a conversa.");
        setActiveContext(previousContext);
        setActiveConversaId(previousId);
        rememberActiveConversaId(previousId);
        setChatKey((key) => key + 1);
      })
      .finally(() => setCreatingChat(false));
  };

  const handleGenerateMonth = async () => {
    if (!contextReady || !selectedCiclo?.id || !selectedCiclo?.cliente_id ||
      selectedCiclo.cliente_id !== activeContext.clienteId ||
      !monthlyPlan.canGenerate || creatingChat || monthlyRequest) return;
    const context = {
      clienteId: selectedCiclo.cliente_id,
      cicloId: selectedCiclo.id,
      pecaId: "",
    };
    const prompt = buildMonthlyRoteiroRequest(monthlyPlan, {
      clientName: clientDisplayName(selectedCliente, ""),
      monthName: selectedCiclo.nome_ciclo || "",
    });
    if (!prompt) return;

    setChatRetryAction({ type: "generate" });
    setCreatingChat(true);
    setNewChatError("");
    try {
      // Se a tarefa abriu um chat do ciclo ainda vazio, reutilizá-lo:
      // criar outra conversa para gerar o mês gerava escritas desnecessárias e
      // falhas de CriarConversaIA. Nunca reaproveitar um chat com mensagens.
      let conversa = null;
      {
        // Uma abertura que falhou não prova que não existe conversa.
        // Recuperar o mesmo contexto antes de decidir criar outra.
        const current = activeConversaId
          ? await getConversaById(activeConversaId)
          : await getOrCreateConversa(context);
        if (current?.tipo === "roteiro" && current?.status === "ativa"
          && current?.cliente_id === context.clienteId
          && current?.ciclo_mensal_id === context.cicloId
          && !String(current?.peca_conteudo_id || "").trim()) {
          const messages = await loadMessages(current.id);
          if (!Array.isArray(messages)) throw new Error("Não foi possível conferir o histórico da conversa.");
          if (messages.length === 0) conversa = current;
        }
      }
      // Conversas com histórico preservam o fluxo anterior: uma conversa
      // nova do mesmo ciclo, sem sobrescrever versões ou revisões existentes.
      if (!conversa) conversa = await createNewConversa("roteiro", context);
      if (conversa.cliente_id !== context.clienteId ||
        conversa.ciclo_mensal_id !== context.cicloId || conversa.peca_conteudo_id) {
        throw new Error("Não foi possível vincular a nova conversa ao ciclo.");
      }
      setActiveContext(contextFromConversation(conversa));
      setActiveConversaId(conversa.id);
      rememberActiveConversaId(conversa.id);
      setMonthlyRequest({
        id: conversa.id + ":" + Date.now(),
        conversaId: conversa.id,
        clientId: context.clienteId,
        cycleId: context.cicloId,
        count: monthlyPlan.pendingCount,
        prompt,
      });
      setSidebarRefresh(value => value + 1);
      setChatKey(value => value + 1);
      setMobileSidebarOpen(false);
      if (requestedConversaId || requestedCicloId || requestedClienteId || requestedPecaId) {
        const next = new URLSearchParams(searchParams);
        next.delete("conversa");
        next.delete("ciclo");
        next.delete("cliente");
        next.delete("peca");
        setSearchParams(next, { replace: true });
      }
    } catch (error) {
      setNewChatError(error?.message || "Não foi possível preparar os roteiros do mês. Tente novamente sem perder o briefing.");
    } finally {
      setCreatingChat(false);
    }
  };

  return (
    <div className="os-ai-page os-roteiros-page flex h-full w-full min-h-0 flex-col gap-0 overflow-hidden">
      {/* Page header */}
      <div className="os-ai-page-header os-roteiros-page-header mb-2 flex items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-foreground/60 hover:text-foreground xl:hidden"
            title="Abrir histórico"
            aria-label="Abrir histórico"
          >
            <Menu className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => setSidebarOpen((v) => !v)} className="hidden rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground xl:flex" title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}>
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-black text-foreground sm:text-2xl">Roteiros IA</h1>
            <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">Converse, revise e publique roteiros.</p>
          </div>
        </div>
        <button type="button" aria-label="Novo chat" title="Novo chat" onClick={handleNewChat} disabled={creatingChat || Boolean(monthlyRequest)} className="os-mobile-compact-action inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white disabled:opacity-70 xl:hidden"><Plus className="h-3.5 w-3.5" />Novo</button>
      </div>

      {activeContext.cicloId && (
        <CycleRoteiroContextPanel
          key={activeContext.cicloId}
          ciclo={selectedCiclo}
          clienteNome={clientDisplayName(selectedCliente, "")}
          plan={monthlyPlan}
          loading={contextLoading}
          error={contextError}
          generating={creatingChat || Boolean(monthlyRequest)}
          onGenerate={() => void handleGenerateMonth()}
          onContinueConversation={focusCurrentConversation}
          onRetry={() => {
            setGenerationRefresh((value) => value + 1);
            setRouteRetry((value) => value + 1);
            void Promise.all([
              clientesQuery.refetch?.(), ciclosQuery.refetch?.(),
              pecasQuery.refetch?.(), tarefasQuery.refetch?.(),
            ]);
          }}
        />
      )}
      {newChatError ? (
        <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-red-400">
          <span>{newChatError}</span>
          <button type="button" className="rounded-lg border border-border px-2 py-1 text-foreground" onClick={() => {
            setNewChatError("");
            if (chatRetryAction.type === "generate") void handleGenerateMonth();
            else if (chatRetryAction.type === "new") handleNewChat();
            else if (chatRetryAction.type === "select") void handleSelectConversa(chatRetryAction.id);
            else if (requestedConversaId) void handleSelectConversa(requestedConversaId);
            else setRouteRetry((value) => value + 1);
          }}>Tentar novamente</button>
        </div>
      ) : null}

      {/* Main layout: sidebar + chat */}
      <div className="os-roteiros-workspace flex w-full min-h-0 flex-1 gap-2.5 items-stretch overflow-hidden">
        {/* Sidebar */}
        {sidebarOpen && desktopViewport && (
          <div className="hidden xl:block">
          <ConversasSidebar
            activeConversaId={activeConversaId}
            onSelect={handleSelectConversa}
            onNewChat={() => void handleNewChat()}
            refresh={sidebarRefresh}
          />
          </div>
        )}

        {/* Chat area */}
        <div className="flex w-full min-h-0 flex-1 min-w-0">
          <RoteiroIAChat
            key={chatKey}
            clienteId={activeContext.clienteId}
            cicloId={activeContext.cicloId}
            pecaId={activeContext.pecaId}
            clienteNome={clientDisplayName(selectedCliente, "")}
            cicloNome={selectedCiclo?.nome_ciclo || ""}
            cicloBriefing={selectedCiclo?.briefing_mensal || ""}
            cicloPautas={selectedCiclo?.pautas_mes || ""}
            activeConversaId={activeConversaId}
            onConversaChange={handleConversaChange}
            conversationError={!activeConversaId ? newChatError : ""}
            conversationPending={creatingChat || Boolean(
              !activeConversaId && !requestedConversaId &&
              (requestedClienteId || requestedCicloId || requestedPecaId)
            )}
            monthlyGenerationRequest={monthlyRequest}
            onMonthlyRequestFinished={() => setMonthlyRequest(null)}
            onRoteirosSalvos={refreshGenerations}
            showHeader={false}
          />
        </div>
      </div>
      <MobileChatDrawer open={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)}>
        <ConversasSidebar activeConversaId={activeConversaId} onSelect={handleSelectConversa} onNewChat={() => void handleNewChat()} refresh={sidebarRefresh} />
      </MobileChatDrawer>
    </div>
  );
}