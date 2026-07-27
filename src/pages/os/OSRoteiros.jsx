// @ts-nocheck
import { useMemo, useState } from "react";
import { Menu, Sparkles, X } from "lucide-react";
import { RoteiroIAChat } from "@/features/os/roteiros/RoteiroIAChat";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import { associateConversaContext, createNewConversa, getConversaById } from "@/features/os/roteiros/conversaIAService";
import { MobileChatDrawer } from "@/components/os/MobileChatDrawer";
import { useCiclosMensais, useClientes, usePecas } from "@/hooks/next-os/useNextOS";

const EMPTY_CONTEXT = { clienteId: "", cicloId: "", pecaId: "" };

export default function OSRoteiros() {
  const [activeConversaId, setActiveConversaId] = useState(null);
  const [chatKey, setChatKey] = useState(0);           // Force remount on new chat / select
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [contextDraft, setContextDraft] = useState(EMPTY_CONTEXT);
  const [activeContext, setActiveContext] = useState(EMPTY_CONTEXT);
  const [pendingAssociationId, setPendingAssociationId] = useState(null);
  const [savingContext, setSavingContext] = useState(false);
  const [contextError, setContextError] = useState("");
  const clientes = useClientes().data || [];
  const ciclos = useCiclosMensais().data || [];
  const pecas = usePecas().data || [];

  const selectedCliente = clientes.find((item) => item.id === activeContext.clienteId);
  const selectedCiclo = ciclos.find((item) => item.id === activeContext.cicloId);
  const selectableCycles = useMemo(() => ciclos
    .filter((item) => item.cliente_id === contextDraft.clienteId)
    .sort((a, b) => String(b.mes_referencia || "").localeCompare(String(a.mes_referencia || ""))), [ciclos, contextDraft.clienteId]);
  const selectablePieces = useMemo(() => pecas.filter((item) => (
    (item.cliente_id || ciclos.find((cycle) => cycle.id === item.ciclo_mensal_id)?.cliente_id) === contextDraft.clienteId
    && (!contextDraft.cicloId || item.ciclo_mensal_id === contextDraft.cicloId)
  )), [pecas, ciclos, contextDraft.clienteId, contextDraft.cicloId]);

  const contextFromConversation = (conversa) => ({
    clienteId: conversa?.cliente_id || "",
    cicloId: conversa?.ciclo_mensal_id || "",
    pecaId: conversa?.peca_conteudo_id || "",
  });

  const openNewContext = () => {
    setPendingAssociationId(null);
    setContextDraft(EMPTY_CONTEXT);
    setContextError("");
    setContextOpen(true);
  };

  // Called by RoteiroIAChat when it creates or updates a conversa
  const handleConversaChange = (id) => {
    setSidebarRefresh((r) => r + 1);
    if (id === null) {
      // "Nova conversa" requested from within chat
      setActiveConversaId(null);
      setChatKey((k) => k + 1);
    } else {
      setActiveConversaId(id);
    }
  };

  // Called by sidebar when user picks a conversa
  const handleSelectConversa = async (id) => {
    if (id === activeConversaId) return;
    const conversa = await getConversaById(id);
    const nextContext = contextFromConversation(conversa);
    if (!nextContext.clienteId) {
      setPendingAssociationId(id);
      setContextDraft(nextContext);
      setContextError("");
      setContextOpen(true);
      return;
    }
    setActiveContext(nextContext);
    setActiveConversaId(id);
    setChatKey((k) => k + 1);
    setMobileSidebarOpen(false);
  };

  const handleConfirmContext = async () => {
    if (!contextDraft.clienteId || savingContext) return;
    setSavingContext(true);
    setContextError("");
    try {
      const selectedPiece = pecas.find((item) => item.id === contextDraft.pecaId);
      const finalContext = {
        clienteId: contextDraft.clienteId,
        cicloId: selectedPiece?.ciclo_mensal_id || contextDraft.cicloId || "",
        pecaId: contextDraft.pecaId || "",
      };
      const conversa = pendingAssociationId
        ? await associateConversaContext(pendingAssociationId, finalContext)
        : await createNewConversa("roteiro", finalContext);
      setActiveContext(finalContext);
      setActiveConversaId(conversa.id);
      setChatKey((key) => key + 1);
      setSidebarRefresh((value) => value + 1);
      setContextOpen(false);
      setPendingAssociationId(null);
    } catch (error) {
      setContextError(error.message || "Não foi possível preparar a conversa.");
    } finally {
      setSavingContext(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-96px)] min-h-0 flex-col gap-0 overflow-hidden">
      {/* Page header */}
      <div className="mb-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground md:hidden"
            title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}
          >
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => setSidebarOpen((v) => !v)} className="hidden rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground md:flex" title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}>
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <button type="button" onClick={openNewContext} className="rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white md:hidden">Novo chat</button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2">
              <Sparkles className="h-6 w-6 text-next-pink" />
              Assistente de Roteiros IA
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Gere roteiros profissionais para Reels, TikTok, Stories e Ads.
            </p>
          </div>
        </div>
      </div>

      {/* Main layout: sidebar + chat */}
      <div className="flex min-h-0 flex-1 gap-4 items-stretch overflow-hidden">
        {/* Sidebar */}
        {sidebarOpen && (
          <div className="hidden md:block">
          <ConversasSidebar
            activeConversaId={activeConversaId}
            onSelect={handleSelectConversa}
            onNewChat={openNewContext}
            refresh={sidebarRefresh}
          />
          </div>
        )}

        {/* Chat area */}
        <div className="flex min-h-0 flex-1 min-w-0">
          <RoteiroIAChat
            key={chatKey}
            clienteId={activeContext.clienteId}
            cicloId={activeContext.cicloId}
            pecaId={activeContext.pecaId}
            clienteNome={selectedCliente?.nome || ""}
            cicloNome={selectedCiclo?.nome_ciclo || ""}
            activeConversaId={activeConversaId}
            onConversaChange={handleConversaChange}
            showHeader={false}
          />
        </div>
      </div>
      <MobileChatDrawer open={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)}>
        <ConversasSidebar activeConversaId={activeConversaId} onSelect={handleSelectConversa} onNewChat={openNewContext} refresh={sidebarRefresh} />
      </MobileChatDrawer>

      {contextOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !savingContext) setContextOpen(false);
        }}>
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-foreground">{pendingAssociationId ? "Associar conversa" : "Novo roteiro"}</h2>
                <p className="mt-1 text-xs text-muted-foreground">Cliente obrigatório; ciclo e peça são opcionais.</p>
              </div>
              <button type="button" onClick={() => setContextOpen(false)} disabled={savingContext} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-4">
              <label className="block text-xs font-semibold text-muted-foreground">
                Cliente *
                <select
                  value={contextDraft.clienteId}
                  onChange={(event) => {
                    const clienteId = event.target.value;
                    const suggested = ciclos
                      .filter((item) => item.cliente_id === clienteId && !["concluido", "cancelado"].includes(item.status_do_ciclo))
                      .sort((a, b) => String(b.mes_referencia || "").localeCompare(String(a.mes_referencia || "")))[0];
                    setContextDraft({ clienteId, cicloId: suggested?.id || "", pecaId: "" });
                  }}
                  className="mt-1 w-full rounded-xl border border-border bg-secondary px-3 py-2.5 text-sm text-foreground"
                >
                  <option value="">Selecionar...</option>
                  {clientes.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.nome}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-muted-foreground">
                Ciclo mensal
                <select value={contextDraft.cicloId} onChange={(event) => setContextDraft((current) => ({ ...current, cicloId: event.target.value, pecaId: "" }))} disabled={!contextDraft.clienteId} className="mt-1 w-full rounded-xl border border-border bg-secondary px-3 py-2.5 text-sm text-foreground disabled:opacity-50">
                  <option value="">Sem ciclo</option>
                  {selectableCycles.map((ciclo) => <option key={ciclo.id} value={ciclo.id}>{ciclo.nome_ciclo} · {ciclo.mes_referencia}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-muted-foreground">
                Peça
                <select value={contextDraft.pecaId} onChange={(event) => setContextDraft((current) => ({ ...current, pecaId: event.target.value }))} disabled={!contextDraft.clienteId} className="mt-1 w-full rounded-xl border border-border bg-secondary px-3 py-2.5 text-sm text-foreground disabled:opacity-50">
                  <option value="">Sem peça</option>
                  {selectablePieces.map((peca) => <option key={peca.id} value={peca.id}>{peca.nome_peca}</option>)}
                </select>
              </label>
              {contextError ? <p className="text-xs text-red-400">{contextError}</p> : null}
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setContextOpen(false)} disabled={savingContext} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground">Cancelar</button>
              <button type="button" onClick={() => void handleConfirmContext()} disabled={!contextDraft.clienteId || savingContext} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{savingContext ? "Salvando..." : pendingAssociationId ? "Associar e abrir" : "Criar conversa"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
