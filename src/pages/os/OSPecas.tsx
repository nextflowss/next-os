import { useMemo, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";

import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { PecaModal } from "@/features/os/pecas/PecaModal";
import { usePecasPageData, useTogglePublishedPecaMutation } from "@/hooks/next-os/useNextOS";
import type { PecaConteudo, PecaStatus } from "@/types/next-os";

const COLUMNS: Array<{ key: PecaStatus; label: string }> = [
  { key: "briefing", label: "Briefing" },
  { key: "roteiro", label: "Roteiro" },
  { key: "producao", label: "Produção" },
  { key: "revisao_interna", label: "Revisão" },
  { key: "aguardando_aprovacao", label: "Aprovação" },
  { key: "aprovado", label: "Aprovado" },
  { key: "publicado", label: "Publicado" },
];

export default function OSPecas() {
  const [selectedPeca, setSelectedPeca] = useState<PecaConteudo | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const {
    pecas,
    ciclos,
    clientes,
    stats,
    isLoading,
    isFetching,
    error,
    refetchAll,
    getClienteById,
    getCicloById,
  } = usePecasPageData();

  const togglePublishedMutation = useTogglePublishedPecaMutation();

  const grouped = useMemo(() => {
    const map = Object.fromEntries(COLUMNS.map((column) => [column.key, [] as PecaConteudo[]])) as Record<
      PecaStatus,
      PecaConteudo[]
    >;

    for (const peca of pecas) {
      const key = COLUMNS.some((column) => column.key === peca.status_da_peca)
        ? (peca.status_da_peca as PecaStatus)
        : "briefing";
      map[key].push(peca);
    }

    return map;
  }, [pecas]);

  const handleCreate = () => {
    setSelectedPeca(null);
    setModalOpen(true);
  };

  const handleEdit = (peca: PecaConteudo) => {
    setSelectedPeca(peca);
    setModalOpen(true);
  };

  const handleModalChange = (open: boolean) => {
    setModalOpen(open);
    if (!open) setSelectedPeca(null);
  };

  const handleTogglePublished = async (peca: PecaConteudo) => {
    await togglePublishedMutation.mutateAsync(peca);
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-white">Peças de conteúdo</h1>
          <p className="text-sm text-white/40">Board editorial por ciclo e status</p>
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
            Nova peça
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: "Total de peças", value: stats.total },
          { label: "Publicadas", value: stats.publicadas },
          { label: "Aguardando aprovação", value: stats.aprovacao },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="mb-1 text-xs text-white/40">{card.label}</p>
            <p className="text-2xl font-black text-white">{card.value}</p>
          </div>
        ))}
      </div>

      {isLoading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message="Não foi possível carregar as peças." onRetry={() => void refetchAll()} />
      ) : pecas.length === 0 ? (
        <EmptyBlock message="Nenhuma peça cadastrada ainda." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((column) => (
            <div key={column.key} className="rounded-2xl border border-border bg-card p-4">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">{column.label}</h2>
                <span className="text-xs text-white/30">{grouped[column.key]?.length || 0}</span>
              </div>

              <div className="min-h-24 space-y-3">
                {(grouped[column.key] || []).map((peca) => {
                  const ciclo = getCicloById(peca.ciclo_mensal_id);
                  const cliente = getClienteById(peca.cliente_id || ciclo?.cliente_id);
                  const isToggling = togglePublishedMutation.isPending && togglePublishedMutation.variables?.id === peca.id;

                  return (
                    <div key={peca.id} className="rounded-xl border border-border bg-secondary p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-white">{peca.nome_peca}</p>
                          <p className="mt-1 text-xs text-white/30">{cliente?.nome || "Sem cliente"}</p>
                          <p className="text-xs text-white/30">{ciclo?.nome_ciclo || "Sem ciclo"}</p>
                        </div>

                        <button type="button" onClick={() => handleEdit(peca)} className="text-xs text-white/30 hover:text-white">
                          Editar
                        </button>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-white/35">
                        <span>{peca.tipo_de_peca || "—"}</span>
                        <span>{peca.canal || "—"}</span>
                        {peca.responsavel ? <span>{peca.responsavel}</span> : null}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void handleTogglePublished(peca)}
                          disabled={isToggling}
                          className={`rounded-lg border px-2 py-1 text-xs ${
                            peca.publicado
                              ? "border-green-500/20 bg-green-500/10 text-green-400"
                              : "border-white/10 text-white/40 hover:text-white"
                          }`}
                        >
                          {isToggling ? "Atualizando..." : peca.publicado ? "Publicado" : "Marcar publicado"}
                        </button>

                        {peca.prazo ? <span className="text-xs text-white/30">{peca.prazo}</span> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <PecaModal open={modalOpen} onOpenChange={handleModalChange} peca={selectedPeca} ciclos={ciclos} clientes={clientes} />
    </div>
  );
}
