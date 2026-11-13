// @ts-nocheck
import { useEffect, useState } from "react";
import { Download, MessageSquare, Plus, Search, Trash2, Sparkles, RefreshCw, Layers3 } from "lucide-react";
import { exportConversaById, listConversasCached, deleteConversa, refreshConversas } from "./conversaIAService";
import { aiHistoryKey, getCachedAIConversations, getAISessionScope } from "./aiHistoryCache";
import { queryClientInstance } from "@/lib/query-client";
import { useClientes } from "@/hooks/next-os/useNextOS";
import { clientDisplayName } from "@/lib/client-display";
import { totalRoteirosFromGenerations } from "./roteiroGenerationHistory";

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const diff = now - d;
  if (diff < 60_000) return "agora";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}min`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function ConversasSidebar({ activeConversaId, onSelect, onNewChat, refresh, tipo = "roteiro", generations = [] }) {
  const [conversations, setConversations] = useState(() => getCachedAIConversations(tipo) || []);
  const [loading, setLoading] = useState(() => !getCachedAIConversations(tipo));
  const scope = getAISessionScope();
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState(null);
  const [exporting, setExporting] = useState(null);
  const clientes = useClientes().data || [];

  // Preserve a lista ao navegar; so revalidar apos o prazo de frescor ou uma alteracao.
  useEffect(() => {
    let active = true;
    const cached = getCachedAIConversations(tipo);
    setConversations(cached || []);
    setLoading(!cached);
    void listConversasCached(30, tipo)
      .then((rows) => { if (active) setConversations(rows.filter((c) => c.status !== "excluida")); })
      .catch(() => { /* manter lista previamente confirmada */ })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [tipo, scope, refresh]);

  // Atualizacoes confirmadas de titulo, status e novos chats aparecem sem nova leitura.
  useEffect(() => {
    const key = aiHistoryKey("list", tipo);
    if (!key) return undefined;
    const signature = JSON.stringify(key);
    return queryClientInstance.getQueryCache().subscribe((event) => {
      if (JSON.stringify(event?.query?.queryKey) !== signature) return;
      const rows = queryClientInstance.getQueryData(key);
      if (Array.isArray(rows)) setConversations(rows);
    });
  }, [tipo, scope]);

  // A volta do navegador/PWA sincroniza em segundo plano apenas se o cache venceu.
  useEffect(() => {
    const onResume = () => {
      if (document.visibilityState === "hidden" || navigator.onLine === false) return;
      void listConversasCached(30, tipo).then((rows) => setConversations(rows)).catch(() => {});
    };
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => { window.removeEventListener("focus", onResume); document.removeEventListener("visibilitychange", onResume); };
  }, [tipo, scope]);


  const handleExport = async (e, conversa) => {
    e.stopPropagation();
    setExporting(conversa.id);
    try {
      await exportConversaById(conversa);
    } catch {
      window.alert("Não foi possível baixar o histórico dessa conversa.");
    } finally {
      setExporting(null);
    }
  };

  const handleDelete = async (e, id) => {
    e.stopPropagation();
    if (!window.confirm("Excluir esta conversa? Esta ação não pode ser desfeita.")) return;
    const previous = conversations;
    setDeleting(id);
    setConversations((current) => current.filter((c) => c.id !== id));
    if (activeConversaId === id) onNewChat();
    try {
      await deleteConversa(id);
      void refreshConversas(tipo);
    } catch {
      setConversations(previous);
    } finally {
      setDeleting(null);
    }
  };

  const filtered = conversations.filter((c) => {
    if (!search) return true;
    const q = search.toLowerCase();
    const linkedClient = clientes.find((cliente) => cliente.id === c.cliente_id);
    return (
      c.titulo?.toLowerCase().includes(q) ||
      c.ultima_mensagem?.toLowerCase().includes(q) ||
      c.cliente_id?.toLowerCase().includes(q) ||
      clientDisplayName(linkedClient, "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="os-ai-sidebar flex h-full w-[min(20rem,calc(100vw-2rem))] flex-shrink-0 flex-col overflow-hidden rounded-2xl border border-border bg-card xl:w-64">
      {/* Header */}
      <div className="border-b border-border p-3">
        <button
          type="button"
          onClick={onNewChat}
          aria-label="Novo chat"
          title="Novo chat"
          className="os-mobile-compact-action flex w-full items-center justify-center gap-2 rounded-xl bg-next-pink px-3 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90 transition-colors"
        >
          <Plus className="h-4 w-4" />
          <span className="sm:hidden">Novo</span><span className="hidden sm:inline">Novo chat</span>
        </button>
      </div>

      {/* Search */}
      <div className="border-b border-border px-3 py-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar..." aria-label="Buscar conversas"
            className="w-full rounded-lg border border-border bg-secondary py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-next-pink/50"
          />
        </div>
      </div>

      {tipo === "roteiro" && (
        <div className="border-b border-border px-3 py-2">
          <p className="text-[10px] leading-4 text-muted-foreground">
            Roteiros vinculados a clientes são compartilhados com a equipe autorizada. Chats avulsos continuam pessoais.
          </p>
        </div>
      )}

      {/* List */}
      <div className="flex-1 overflow-y-auto py-1">
        {loading && conversations.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            Carregando...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center">
            <MessageSquare className="mx-auto mb-2 h-8 w-8 text-muted-foreground/30" />
            <p className="text-xs text-muted-foreground">
              {search ? "Nenhuma conversa encontrada." : "Nenhuma conversa ainda."}
            </p>
          </div>
        ) : (
          filtered.map((c) => {
            const isActive = c.id === activeConversaId;
            const linkedClient = clientes.find((cliente) => cliente.id === c.cliente_id);
            const linkedClientLabel = clientDisplayName(linkedClient, "Cliente vinculado");
            return (
              <div
                key={c.id}
                onClick={() => onSelect(c.id)}
                className={`os-ai-conversation group relative mx-1 my-0.5 cursor-pointer rounded-xl px-3 py-2.5 transition-colors ${
                  isActive
                    ? "bg-next-pink/10 border border-next-pink/20"
                    : "hover:bg-secondary border border-transparent"
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <p className={`truncate text-xs font-semibold leading-tight ${isActive ? "text-next-pink" : "text-foreground"}`}>
                    {c.titulo || "Sem título"}
                  </p>
                  <div className="flex flex-shrink-0 items-center gap-0.5 opacity-100 transition-opacity xl:opacity-0 xl:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={(e) => handleExport(e, c)}
                      disabled={exporting === c.id}
                      className="rounded p-0.5 text-muted-foreground hover:text-next-pink"
                      title="Baixar histórico"
                    >
                      <Download className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDelete(e, c.id)}
                      disabled={deleting === c.id}
                      className="rounded p-0.5 text-muted-foreground hover:text-red-400"
                      title="Excluir conversa"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                {c.cliente_id && tipo === "roteiro" && (
                  <p className="mt-0.5 truncate text-[9px] font-semibold uppercase tracking-wide text-next-cyan" title={linkedClientLabel}>{linkedClientLabel} · equipe</p>
                )}
                {!c.cliente_id && tipo === "roteiro" && (
                  <p className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">Chat avulso · pessoal</p>
                )}
                {c.ultima_mensagem && (
                  <p className="mt-0.5 truncate text-[10px] text-muted-foreground leading-tight">
                    {c.ultima_mensagem}
                  </p>
                )}
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-muted-foreground">
                    {formatDate(c.data_ultima_interacao)}
                  </span>
                  {(c.possui_roteiros || c.possui_relatorio) && (
                    <span className="inline-flex items-center gap-0.5 rounded-full border border-next-pink/20 bg-next-pink/10 px-1.5 py-0.5 text-[9px] font-semibold text-next-pink">
                      <Sparkles className="h-2 w-2" />
                      {c.possui_relatorio ? "relatório" : "roteiros"}
                    </span>
                  )}
                  {c.status === "arquivada" && (
                    <span className="rounded-full border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">
                      arquivada
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {tipo === "roteiro" && Array.isArray(generations) && generations.length > 0 ? (
        <details className="shrink-0 border-t border-border bg-card/95">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[10px] font-semibold text-foreground">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Layers3 className="h-3.5 w-3.5 shrink-0 text-next-cyan" />
              <span>Lotes do ciclo</span>
            </span>
            <span className="shrink-0 rounded-full border border-next-pink/20 bg-next-pink/10 px-1.5 py-0.5 text-[9px] font-bold text-next-pink">
              {totalRoteirosFromGenerations(generations)} roteiros
            </span>
          </summary>
          <div className="max-h-44 space-y-1 overflow-y-auto border-t border-border px-2 py-2">
            {generations.map((generation) => {
              const quantity = Number(generation.quantidade_roteiros || 0);
              const firstTitle = Array.isArray(generation.titulos) ? generation.titulos.find(Boolean) : "";
              return (
                <div key={generation.id} className="rounded-lg border border-border bg-secondary/45 px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-next-cyan">Lote {generation.numero_geracao}</span>
                    <span className="text-[9px] text-muted-foreground">{quantity} {quantity === 1 ? "roteiro" : "roteiros"}</span>
                  </div>
                  {firstTitle ? <p className="mt-0.5 truncate text-[9px] text-muted-foreground" title={firstTitle}>{firstTitle}</p> : null}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[9px] text-muted-foreground">
                    {Number(generation.revisoes || 0) > 0 ? <span>{generation.revisoes} rev.</span> : <span>Original</span>}
                    {generation.drive_cliente_pdf_url ? <a href={generation.drive_cliente_pdf_url} target="_blank" rel="noreferrer" className="font-semibold text-next-pink hover:underline">Cliente</a> : null}
                    {generation.drive_producao_pdf_url ? <a href={generation.drive_producao_pdf_url} target="_blank" rel="noreferrer" className="font-semibold text-next-cyan hover:underline">Produção</a> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      ) : null}
    </div>
  );
}
