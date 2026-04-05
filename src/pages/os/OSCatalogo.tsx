import { useMemo, useState } from "react";
import { Eye, EyeOff, Plus, RefreshCw } from "lucide-react";

import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { CatalogoModal } from "@/features/os/catalogo/CatalogoModal";
import { useCatalogoPageData, useToggleCatalogoVisibilityMutation } from "@/hooks/next-os/useNextOS";
import type { Catalogo } from "@/types/next-os";

export default function OSCatalogo() {
  const [selectedItem, setSelectedItem] = useState<Catalogo | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const { items, stats, isLoading, isFetching, error, refetchAll } = useCatalogoPageData();
  const toggleVisibility = useToggleCatalogoVisibilityMutation();

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => Number(Boolean(b.destaque_site)) - Number(Boolean(a.destaque_site))),
    [items],
  );

  const handleCreate = () => {
    setSelectedItem(null);
    setModalOpen(true);
  };

  const handleEdit = (item: Catalogo) => {
    setSelectedItem(item);
    setModalOpen(true);
  };

  const handleModalChange = (open: boolean) => {
    setModalOpen(open);
    if (!open) setSelectedItem(null);
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-white">Catálogo</h1>
          <p className="text-sm text-white/40">Produtos, planos e ofertas do NEXT OS</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void refetchAll()}
            className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-white/70 transition-colors hover:text-white"
            disabled={isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </button>

          <button
            type="button"
            onClick={handleCreate}
            className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90"
          >
            <Plus className="h-4 w-4" />
            Novo Produto
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-4">
        {[
          { label: "Produtos", value: stats.total },
          { label: "Visíveis no site", value: stats.visiveis },
          { label: "Ativos", value: stats.ativos },
          { label: "Em uso em contratos", value: stats.emUso },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="mb-1 text-xs text-white/40">{card.label}</p>
            <p className="text-2xl font-black text-white">{card.value}</p>
          </div>
        ))}
      </div>

      {isLoading ? (
        <LoadingBlock heightClassName="h-40" />
      ) : error ? (
        <ErrorBlock message="Não foi possível carregar o catálogo." onRetry={() => void refetchAll()} />
      ) : sortedItems.length === 0 ? (
        <EmptyBlock message="Nenhum produto cadastrado ainda." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {sortedItems.map((item) => {
            const isToggling = toggleVisibility.isPending && toggleVisibility.variables?.id === item.id;

            return (
              <div key={item.id} className="rounded-2xl border border-border bg-card p-5 transition-all hover:border-white/20">
                <div className="mb-3 flex items-start justify-between">
                  <div className="flex-1">
                    <h3 className="mb-1 font-bold text-white">{item.nome_produto}</h3>
                    {item.linha ? <span className="text-xs text-next-cyan">{item.linha}</span> : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleVisibility.mutateAsync(item)}
                    disabled={isToggling}
                    className={`rounded-lg p-1.5 transition-colors ${
                      item.visivel_no_site
                        ? "bg-green-400/10 text-green-400"
                        : "text-white/30 hover:text-white"
                    }`}
                    title={item.visivel_no_site ? "Visível no site" : "Oculto"}
                  >
                    {item.visivel_no_site ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                  </button>
                </div>

                <p className="mb-3 line-clamp-2 text-sm leading-relaxed text-white/40">{item.resumo_comercial}</p>
                {item.faixa_preco_publica ? (
                  <p className="mb-3 text-sm font-semibold text-next-cyan">{item.faixa_preco_publica}</p>
                ) : null}

                <div className="flex items-center justify-between">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs capitalize ${
                      item.status === "ativo"
                        ? "border-green-400/20 bg-green-400/10 text-green-400"
                        : "border-white/10 text-white/30"
                    }`}
                  >
                    {item.status}
                  </span>

                  <button type="button" onClick={() => handleEdit(item)} className="text-xs text-white/30 transition-colors hover:text-white">
                    Editar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <CatalogoModal open={modalOpen} onOpenChange={handleModalChange} item={selectedItem} />
    </div>
  );
}
