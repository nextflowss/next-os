import { useMemo, useState } from "react";
import { Eye, EyeOff, Plus, RefreshCw, Search, Wand2 } from "lucide-react";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { CatalogoModal } from "@/features/os/catalogo/CatalogoModal";
import { useCatalogoPageData, useSeedCatalogoMutation, useToggleCatalogoVisibilityMutation } from "@/hooks/next-os/useNextOS";
import { REMOVED_CATALOG_SLUGS } from "@/lib/next-os-constants";
import { formatCurrencyBRL } from "@/lib/nextos";
export default function OSCatalogo() {
    const [selectedItem, setSelectedItem] = useState(null);
    const [modalOpen, setModalOpen] = useState(false);
    const [syncDialogOpen, setSyncDialogOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [lineFilter, setLineFilter] = useState("todos");
    const [showArchived, setShowArchived] = useState(false);
    const { items, stats, isLoading, isFetching, error, refetchAll } = useCatalogoPageData();
    const toggleVisibility = useToggleCatalogoVisibilityMutation();
    const seedCatalog = useSeedCatalogoMutation();
    const sortedItems = useMemo(() => {
        return [...items]
            .filter((item) => {
            const searchValue = search.toLowerCase();
            const matchSearch = !search ||
                item.nome_produto?.toLowerCase().includes(searchValue) ||
                item.slug?.toLowerCase().includes(searchValue) ||
                item.resumo_comercial?.toLowerCase().includes(searchValue);
            const matchLine = lineFilter === "todos" || item.linha === lineFilter;
            const isRemoved = REMOVED_CATALOG_SLUGS.includes(item.slug || item.nome_produto);
            const isInactive = item.status === "inativo";
            return matchSearch && matchLine && !isRemoved && (!isInactive || (showArchived && item.arquivado === true)) && (showArchived || item.arquivado !== true);
        })
            .sort((a, b) => Number(Boolean(b.destaque_site)) - Number(Boolean(a.destaque_site)) || Number(a.ordem_exibicao_site || 0) - Number(b.ordem_exibicao_site || 0));
    }, [items, lineFilter, search, showArchived]);
    const lines = useMemo(() => ["todos", ...new Set(items.map((item) => item.linha).filter(Boolean))], [items]);
    const handleCreate = () => {
        setSelectedItem(null);
        setModalOpen(true);
    };
    const handleEdit = (item) => {
        setSelectedItem(item);
        setModalOpen(true);
    };
    const handleModalChange = (open) => {
        setModalOpen(open);
        if (!open)
            setSelectedItem(null);
    };
    return (<div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">Catálogo</h1>
          <p className="text-sm text-muted-foreground">Produtos, planos e ofertas do Next OS</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void refetchAll()} className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground transition-colors hover:opacity-80" disabled={isFetching}>
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`}/> Atualizar
          </button>
          <button type="button" onClick={() => setShowArchived((current) => !current)} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground transition-colors hover:opacity-80">
            {showArchived ? "Ocultar arquivados" : "Ver arquivados"}
          </button>
          <button type="button" onClick={() => setSyncDialogOpen(true)} className="flex items-center gap-2 rounded-xl border border-next-cyan/20 bg-next-cyan/10 px-4 py-2.5 text-sm font-semibold text-next-cyan hover:bg-next-cyan/20" disabled={seedCatalog.isPending}>
            <Wand2 className="h-4 w-4"/> {seedCatalog.isPending ? "Sincronizando..." : "Sincronizar catálogo"}
          </button>
          <button type="button" onClick={handleCreate} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90">
            <Plus className="h-4 w-4"/> Novo Produto
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-4">
        {[
            { label: "Produtos", value: stats.total },
            { label: "Visíveis no site", value: stats.visiveis },
            { label: "Ativos", value: stats.ativos },
            { label: "Em uso em contratos", value: stats.emUso },
        ].map((card) => (<div key={card.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="mb-1 text-xs text-muted-foreground">{card.label}</p>
            <p className="text-2xl font-black text-foreground">{card.value}</p>
          </div>))}
      </div>

      <div className="mb-6 flex flex-col gap-3 xl:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/30"/>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome, slug ou resumo..." className="w-full rounded-xl border border-border bg-card py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none"/>
        </div>
        <select value={lineFilter} onChange={(event) => setLineFilter(event.target.value)} className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
          {lines.map((line) => <option key={line} value={line}>{line === "todos" ? "Todas as linhas" : line}</option>)}
        </select>
      </div>

      {isLoading ? (<LoadingBlock heightClassName="h-40"/>) : error ? (<ErrorBlock message="Não foi possível carregar o catálogo." onRetry={() => void refetchAll()}/>) : sortedItems.length === 0 ? (<EmptyBlock message="Nenhum produto cadastrado ainda."/>) : (<div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sortedItems.map((item) => {
                const isToggling = toggleVisibility.isPending && toggleVisibility.variables?.id === item.id;
                return (<div key={item.id} className="rounded-2xl border border-border bg-card p-5 transition-all hover:border-foreground/20">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="mb-1 truncate font-bold text-foreground">{item.nome_produto}</h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-next-cyan">
                      {item.linha ? <span>{item.linha}</span> : null}
                      {item.slug ? <span>• {item.slug}</span> : null}
                    </div>
                  </div>

                  <button type="button" onClick={() => void toggleVisibility.mutateAsync({ id: item.id, visivel_no_site: item.visivel_no_site })} disabled={isToggling} className={`rounded-lg p-1.5 transition-colors ${item.visivel_no_site ? "bg-green-400/10 text-green-400" : "text-foreground/30 hover:text-foreground"}`} title={item.visivel_no_site ? "Visível no site" : "Oculto"}>
                    {item.visivel_no_site ? <Eye className="h-4 w-4"/> : <EyeOff className="h-4 w-4"/>}
                  </button>
                </div>

                <p className="mb-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{item.resumo_comercial}</p>

                <div className="mb-3 grid grid-cols-2 gap-2 text-xs text-foreground/50">
                  <div className="rounded-xl border border-border bg-secondary p-3">
                    <p className="mb-1 text-muted-foreground">Preço</p>
                    <p className="font-medium text-foreground">{item.faixa_preco_publica || formatCurrencyBRL(item.preco ?? 0)}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-secondary p-3">
                    <p className="mb-1 text-muted-foreground">Entrega</p>
                    <p className="line-clamp-2 text-foreground">{item.entrega_padrao || "—"}</p>
                  </div>
                </div>

                <div className="mb-4 flex flex-wrap gap-2 text-xs">
                  <span className={`rounded-full border px-2 py-0.5 capitalize ${item.status === "ativo" ? "border-green-400/20 bg-green-400/10 text-green-400" : "border-border text-muted-foreground"}`}>{item.status}</span>
                  {item.arquivado === true ? <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-amber-400">Arquivado</span> : null}
                  {item.tem_trafego ? <span className="rounded-full border border-next-cyan/20 bg-next-cyan/10 px-2 py-0.5 text-next-cyan">Tráfego</span> : null}
                  {item.tem_relatorio ? <span className="rounded-full border border-next-purple/20 bg-next-purple/10 px-2 py-0.5 text-next-purple">Relatório</span> : null}
                  {item.tem_check_semanal ? <span className="rounded-full border border-yellow-500/20 bg-yellow-500/10 px-2 py-0.5 text-yellow-400">Check semanal</span> : null}
                </div>

                <div className="flex items-center justify-between">
                  <div className="text-xs text-muted-foreground">Vídeos {item.qtd_videos || 0} • Artes IA {item.qtd_artes_ia || 0}</div>
                  <button type="button" onClick={() => handleEdit(item)} className="text-xs text-foreground/40 transition-colors hover:text-foreground">Editar</button>
                </div>
              </div>);
            })}
        </div>)}

      <CatalogoModal open={modalOpen} onOpenChange={handleModalChange} item={selectedItem}/>

      {syncDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setSyncDialogOpen(false)}>
          <div className="mx-4 w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-2 text-lg font-bold text-foreground">Sincronizar catálogo</h3>
            <p className="mb-1 text-sm text-muted-foreground">Esta ação cria produtos padrão que ainda não existem no catálogo.</p>
            <p className="mb-5 text-xs text-amber-400">⚠️ Produtos já existentes podem ter seus campos sobrescritos pelos valores padrão. Confirme apenas se quiser restaurar os padrões.</p>
            <div className="flex gap-3 justify-end">
              <button type="button" onClick={() => setSyncDialogOpen(false)} className="rounded-xl border border-border bg-secondary px-4 py-2 text-sm text-foreground">Cancelar</button>
              <button type="button" onClick={async () => { setSyncDialogOpen(false); await seedCatalog.mutateAsync(); }} className="rounded-xl bg-next-cyan px-4 py-2 text-sm font-semibold text-white hover:bg-next-cyan/90">Confirmar sincronização</button>
            </div>
          </div>
        </div>
      )}
    </div>);
}
