// @ts-nocheck
import { useState } from "react";
import { Menu, Sparkles, X } from "lucide-react";
import { RoteiroIAChat } from "@/features/os/roteiros/RoteiroIAChat";
import { ConversasSidebar } from "@/features/os/roteiros/ConversasSidebar";
import { createNewConversa } from "@/features/os/roteiros/conversaIAService";
import { MobileChatDrawer } from "@/components/os/MobileChatDrawer";

export default function OSRoteiros() {
  const [activeConversaId, setActiveConversaId] = useState(null);
  const [chatKey, setChatKey] = useState(0);           // Force remount on new chat / select
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Called by RoteiroIAChat when it creates or updates a conversa
  const handleConversaChange = (id) => {
    setSidebarRefresh((r) => r + 1);
    if (id === null) {
      // "Nova conversa" requested from within chat
      setActiveConversaId(null);
      setChatKey((k) => k + 1);
    }
  };

  // Called by sidebar when user picks a conversa
  const handleSelectConversa = (id) => {
    if (id === activeConversaId) return;
    setActiveConversaId(id);
    setChatKey((k) => k + 1);
    setMobileSidebarOpen(false);
  };

  // Called by sidebar "+ Novo chat" button
  // Cria sempre uma conversa nova — nunca reutiliza a conversa ativa existente.
  const handleNewChat = async () => {
    const nova = await createNewConversa("roteiro");
    setActiveConversaId(nova.id);
    setChatKey((k) => k + 1);
    setSidebarRefresh((r) => r + 1);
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
          <button type="button" onClick={() => void handleNewChat()} className="rounded-xl bg-next-pink px-3 py-2 text-xs font-semibold text-white md:hidden">Novo chat</button>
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
            onNewChat={handleNewChat}
            refresh={sidebarRefresh}
          />
          </div>
        )}

        {/* Chat area */}
        <div className="flex min-h-0 flex-1 min-w-0">
          <RoteiroIAChat
            key={chatKey}
            activeConversaId={activeConversaId}
            onConversaChange={handleConversaChange}
            showHeader={false}
          />
        </div>
      </div>
      <MobileChatDrawer open={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)}>
        <ConversasSidebar activeConversaId={activeConversaId} onSelect={handleSelectConversa} onNewChat={handleNewChat} refresh={sidebarRefresh} />
      </MobileChatDrawer>
    </div>
  );
}
