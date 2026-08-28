// @ts-nocheck
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { RoteiroIAChat } from "@/features/os/roteiros/RoteiroIAChat";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import { createNewConversa, getConversaById } from "@/features/os/roteiros/conversaIAService";
import { MobileChatDrawer } from "@/components/os/MobileChatDrawer";
import { useCiclosMensais, useClientes } from "@/hooks/next-os/useNextOS";
import { AIAssistantAvatar } from "@/components/os/AIAssistantAvatar";

const EMPTY_CONTEXT = { clienteId: "", cicloId: "", pecaId: "" };
const ACTIVE_CONVERSA_STORAGE_KEY = "nextos_roteiros_active_conversa_id";

function getStoredActiveConversaId() {
  try { return window.localStorage.getItem(ACTIVE_CONVERSA_STORAGE_KEY) || null; } catch { return null; }
}

function rememberActiveConversaId(id) {
  try {
    if (id) window.localStorage.setItem(ACTIVE_CONVERSA_STORAGE_KEY, id);
    else window.localStorage.removeItem(ACTIVE_CONVERSA_STORAGE_KEY);
  } catch {}
}

export default function OSRoteiros() {
  const [activeConversaId, setActiveConversaId] = useState(() => getStoredActiveConversaId());
  const [chatKey, setChatKey] = useState(0);           // Force remount on new chat / select
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [activeContext, setActiveContext] = useState(EMPTY_CONTEXT);
  const [creatingChat, setCreatingChat] = useState(false);
  const [newChatError, setNewChatError] = useState("");
  const clientes = useClientes().data || [];
  const ciclos = useCiclosMensais().data || [];

  const selectedCliente = clientes.find((item) => item.id === activeContext.clienteId);
  const selectedCiclo = ciclos.find((item) => item.id === activeContext.cicloId);

  const contextFromConversation = (conversa) => ({
    clienteId: conversa?.cliente_id || "",
    cicloId: conversa?.ciclo_mensal_id || "",
    pecaId: conversa?.peca_conteudo_id || "",
  });

  // Called by RoteiroIAChat when it creates or updates a conversa
  const handleConversaChange = (id, updatedConversation) => {
    setSidebarRefresh((r) => r + 1);
    if (id === null) {
      // "Nova conversa" requested from within chat
      setActiveConversaId(null);
      rememberActiveConversaId(null);
      setActiveContext(EMPTY_CONTEXT);
      setChatKey((k) => k + 1);
    } else {
      if (updatedConversation) setActiveContext(contextFromConversation(updatedConversation));
      setActiveConversaId(id);
      rememberActiveConversaId(id);
    }
  };

  // Called by sidebar when user picks a conversa
  const handleSelectConversa = async (id) => {
    setNewChatError("");
    try {
      // Recarrega mesmo quando a conversa já está ativa. Isso permite recuperar
      // o histórico após uma falha transitória sem exigir troca de conversa.
      const conversa = await getConversaById(id);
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

  const handleNewChat = async () => {
    if (creatingChat) return;
    setCreatingChat(true);
    setNewChatError("");
    try {
      const conversa = await createNewConversa("roteiro");
      setActiveContext(EMPTY_CONTEXT);
      setActiveConversaId(conversa.id);
      rememberActiveConversaId(conversa.id);
      setChatKey((key) => key + 1);
      setSidebarRefresh((value) => value + 1);
      setMobileSidebarOpen(false);
    } catch (error) {
      setNewChatError(error.message || "Não foi possível criar a conversa.");
    } finally {
      setCreatingChat(false);
    }
  };

  return (
    <div className="os-ai-page flex h-[calc(100dvh-96px)] w-full min-h-0 flex-col gap-0 overflow-hidden">
      {/* Page header */}
      <div className="os-ai-page-header mb-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground xl:hidden"
            title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}
          >
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => setSidebarOpen((v) => !v)} className="hidden rounded-xl border border-border bg-secondary p-2 text-foreground/60 hover:text-foreground xl:flex" title={sidebarOpen ? "Ocultar histórico" : "Mostrar histórico"}>
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => void handleNewChat()} disabled={creatingChat} className="rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 xl:hidden">{creatingChat ? "Criando..." : "Novo chat"}</button>
          <AIAssistantAvatar className="h-10 w-10" />
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-foreground">
              Roteiros IA
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Gere roteiros profissionais para Reels, TikTok, Stories e Ads.
            </p>
          </div>
        </div>
      </div>

      {/* Main layout: sidebar + chat */}
      <div className="flex w-full min-h-0 flex-1 gap-4 items-stretch overflow-hidden">
        {/* Sidebar */}
        {sidebarOpen && (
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
            clienteNome={selectedCliente?.nome || ""}
            cicloNome={selectedCiclo?.nome_ciclo || ""}
            activeConversaId={activeConversaId}
            onConversaChange={handleConversaChange}
            showHeader={false}
          />
        </div>
      </div>
      {newChatError ? <p className="mt-2 text-xs text-red-400">{newChatError}</p> : null}
      <MobileChatDrawer open={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)}>
        <ConversasSidebar activeConversaId={activeConversaId} onSelect={handleSelectConversa} onNewChat={() => void handleNewChat()} refresh={sidebarRefresh} />
      </MobileChatDrawer>
    </div>
  );
}
