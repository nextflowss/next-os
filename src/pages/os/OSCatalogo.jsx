import { useMemo, useState } from "react";
import { Eye, EyeOff, Plus, RefreshCw, Wand2 } from "lucide-react";
import { ListToolbar } from "@/components/os/ListToolbar";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { CatalogoModal } from "@/features/os/catalogo/CatalogoModal";
import { ProdutoCatalogoModal } from "@/features/os/catalogo/ProdutoCatalogoModal";
import { NativeCatalogDraftModal, canOpenNativeCatalogDraft } from "@/features/os/catalogo/NativeCatalogDraftModal";
import { appParams } from "@/lib/app-params";
import { useCatalogoPageData, useSeedCatalogoMutation, useToggleCatalogoVisibilityMutation } from "@/hooks/next-os/useNextOS";
import { REMOVED_CATALOG_SLUGS } from "@/lib/next-os-constants";
import { MetricGrid } from "@/components/os/MetricGrid";
import { formatDeliverablesSummary, formatPriceLabel, normalizeServices, serviceLabel } from "@/features/os/catalogo/catalogo.options";
import { useAuth } from "@/lib/AuthContext";
import { CompactActionsMenu } from "@/components/os/CompactActionsMenu";
import { FilterDisclosure } from "@/components/os/FilterDisclosure";

export default function OSCatalogo({ mode = "servicos" }) {
  const { isPlatformAdmin, empresaId, nativeCapabilities, canPerform } = useAuth();
  const native = appParams.nativeSession === true;
  const editableDraft = (item) => isProducts && (nativeCapabilities?.catalogDraftMetadataId === item?.id ||
    nativeCapabilities?.catalogDraftMetadataIds?.includes(item?.id)) &&
    canPerform?.("update", "Catalogo") && canOpenNativeCatalogDraft(item);
  const isProducts = mode === "produtos";
  const [selectedItem, setSelectedItem] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [lineFilter, setLineFilter] = useState("todos");
  const [showArchived, setShowArchived] = useState(false);
  const { items, isLoading, isFetching, error, refetchAll } = useCatalogoPageData();
  const toggleVisibility = useToggleCatalogoVisibilityMutation();
  const seedCatalog = useSeedCatalogoMutation();

  const scopedItems = useMemo(() => items.filter((item) => (
    isProducts ? item.tipo_item === "produto" : item.tipo_item !== "produto"
  )), [items, isProducts]);

  const displayedItems = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return [...scopedItems]
      .filter((item) => {
        if (!isProducts && REMOVED_CATALOG_SLUGS.includes(item.slug || item.nome_produto)) return false;
        if (!showArchived && item.arquivado === true) return false;
        if (lineFilter !== "todos" && item.linha !== lineFilter) return false;
        if (!needle) return true;
        return [
          item.nome_produto,
          item.slug,
          item.linha,
          item.resumo_comercial,
          item.especificacao,
          item.unidade_venda,
        ].some((value) => String(value || "").toLowerCase().includes(needle));
      })
      .sort((a, b) => Number(Boolean(b.destaque_site)) - Number(Boolean(a.destaque_site))
        || Number(a.ordem_exibicao_site || 0) - Number(b.ordem_exibicao_site || 0)
        || String(a.nome_produto || "").localeCompare(String(b.nome_produto || ""), "pt-BR"));
  }, [scopedItems, isProducts, search, lineFilter, showArchived]);

  const lines = useMemo(() => ["todos", ...new Set(scopedItems.map((item) => item.linha).filter(Boolean))], [scopedItems]);
  const activeCount = scopedItems.filter((item) => item.arquivado !== true && item.status === "ativo").length;
  const archivedCount = scopedItems.filter((item) => item.arquivado === true).length;
  const visibleCount = scopedItems.filter((item) => item.visivel_no_site === true && item.arquivado !== true).length;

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
    if (!open) setSelectedItem(null);
  };

  const actionItems = [
    { key: "refresh", label: isFetching ? "Atualizando..." : "Atualizar", icon: RefreshCw, disabled: isFetching, onSelect: () => void refetchAll() },
    ...(!isProducts && !native ? [{
      key: "sync", label: seedCatalog.isPending ? "Sincronizando..." : "Sincronizar serviços", icon: Wand2,
      disabled: seedCatalog.isPending, onSelect: () => setSyncDialogOpen(true),
    }] : []),
    { key: "archived", label: showArchived ? "Ocultar arquivados" : "Ver arquivados", onSelect: () => setShowArchived((current) => !current) },
  ];

  const title = isProducts ? "Produtos" : "Serviços";
  const searchLabel = isProducts ? "Buscar produto" : "Buscar serviço";

  return (
    <div className="os-page">
      <ListToolbar
        title={title}
        search={search}
        onSearchChange={setSearch}
        searchLabel={searchLabel}
        actions={<>
          <CompactActionsMenu items={actionItems} />
          <button type="button" aria-label={isProducts ? "Novo Produto" : "Novo Serviço"} disabled={native} title={native ? "Cadastro ainda indisponível no catálogo independente" : undefined} onClick={native ? undefined : handleCreate} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90">
            <Plus className="h-4 w-4" /> Novo
          </button>
        </>}
        controls={(
          <FilterDisclosure activeCount={lineFilter !== "todos" ? 1 : 0} onClear={() => setLineFilter("todos")}>
            <select value={lineFilter} onChange={(event) => setLineFilter(event.target.value)} className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground sm:max-w-sm">
              {lines.map((line) => <option key={line} value={line}>{line === "todos" ? "Categorias" : line}</option>)}
            </select>
          </FilterDisclosure>
        )}
      />

      <MetricGrid className="sm:grid-cols-3" items={[
        { label: title, value: scopedItems.length },
        { label: "Ativos", value: activeCount },
        ...(isProducts ? [{ label: "Arquivados", value: archivedCount }] : isPlatformAdmin ? [{ label: "No site", value: visibleCount }] : []),
      ]} />

      {isLoading ? <LoadingBlock heightClassName="h-40" />
        : error ? <ErrorBlock message={`Não foi possível carregar ${title.toLowerCase()}.`} onRetry={() => void refetchAll()} />
          : displayedItems.length === 0 ? <EmptyBlock message={isProducts ? "Nenhum produto cadastrado." : "Nenhum serviço cadastrado."} />
            : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {displayedItems.map((item) => {
                  const isToggling = toggleVisibility.isPending && toggleVisibility.variables?.id === item.id;
                  return (
                    <div key={item.id} className="rounded-2xl border border-border bg-card p-5 transition-all hover:border-foreground/20">
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate font-bold text-foreground">{item.nome_produto}</h3>
                          <p className="mt-1 truncate text-xs text-next-cyan">{item.linha || (isProducts ? "Produto" : "Serviço")}</p>
                        </div>
                        {!native && !isProducts && isPlatformAdmin ? (
                          <button type="button" onClick={() => void toggleVisibility.mutateAsync({ id: item.id, visivel_no_site: item.visivel_no_site })} disabled={isToggling} className={`rounded-lg p-1.5 ${item.visivel_no_site ? "bg-green-400/10 text-green-400" : "text-foreground/30 hover:text-foreground"}`} title={item.visivel_no_site ? "Visível no site" : "Oculto do site"}>
                            {item.visivel_no_site ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                          </button>
                        ) : null}
                      </div>

                      {isProducts ? (
                        <div className="space-y-3">
                          {item.especificacao ? <p className="text-sm text-foreground/80">{item.especificacao}</p> : null}
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-muted-foreground">Venda</p><p className="mt-1 font-semibold text-foreground">{item.unidade_venda || "unidade"}</p></div>
                            <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-muted-foreground">Preço</p><p className="mt-1 font-semibold text-foreground">{formatPriceLabel(item)}</p></div>
                          </div>
                          {item.resumo_comercial ? <p className="line-clamp-2 text-xs text-muted-foreground">{item.resumo_comercial}</p> : null}
                        </div>
                      ) : (
                        <>
                          {item.resumo_comercial ? <p className="mb-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{item.resumo_comercial}</p> : null}
                          <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-muted-foreground">Preço</p><p className="mt-1 font-medium text-foreground">{formatPriceLabel(item)}</p></div>
                            <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-muted-foreground">Entrega</p><p className="mt-1 line-clamp-2 text-foreground">{formatDeliverablesSummary(item)}</p></div>
                          </div>
                          <div className="flex flex-wrap gap-2 text-xs">
                            {normalizeServices(item).slice(0, 3).map((service) => <span key={service} className="rounded-full border border-next-cyan/20 bg-next-cyan/10 px-2 py-0.5 text-next-cyan">{serviceLabel(service)}</span>)}
                          </div>
                        </>
                      )}

                      <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                        <span className={`text-xs font-semibold ${item.status === "ativo" ? "text-green-400" : "text-muted-foreground"}`}>{item.arquivado ? "Arquivado" : item.status || "ativo"}</span>
                        <button type="button" disabled={native && !editableDraft(item)}
                          onClick={native && !editableDraft(item) ? undefined : () => handleEdit(item)}
                          aria-label={native ? "Editar dados de " + item.nome_produto : undefined}
                          title={native && !editableDraft(item) ? "Item somente para consulta na versão independente" : undefined}
                          className="text-xs font-semibold text-foreground/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50">Editar</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

      {native
        ? modalOpen && editableDraft(selectedItem) && <NativeCatalogDraftModal
          key={empresaId + ":" + selectedItem.id} empresaId={empresaId} itemId={selectedItem.id}
          onClose={() => handleModalChange(false)}
          onSaved={() => { handleModalChange(false); void refetchAll(); }} />
        : isProducts
          ? <ProdutoCatalogoModal open={modalOpen} onOpenChange={handleModalChange} item={selectedItem} />
          : <CatalogoModal open={modalOpen} onOpenChange={handleModalChange} item={selectedItem} canManageSite={isPlatformAdmin} />}

      {!native && !isProducts && syncDialogOpen ? (
        <div className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setSyncDialogOpen(false)}>
          <div className="os-modal-panel w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <h3 className="text-lg font-bold text-foreground">Sincronizar serviços</h3>
            <p className="mt-2 text-sm text-muted-foreground">Cria serviços padrão que ainda não existem. Registros atuais podem receber os valores padrão.</p>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => setSyncDialogOpen(false)} className="rounded-xl border border-border bg-secondary px-4 py-2 text-sm">Cancelar</button>
              <button type="button" onClick={async () => { setSyncDialogOpen(false); await seedCatalog.mutateAsync(); }} className="rounded-xl bg-next-cyan px-4 py-2 text-sm font-semibold text-white">Confirmar sincronização</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
