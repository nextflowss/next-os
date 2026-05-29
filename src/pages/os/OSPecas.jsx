import { useMemo, useState } from "react";
import { ListChecks, Plus, RefreshCw, Sparkles } from "lucide-react";
import { GerarTarefasPecaDialog } from "@/features/os/pecas/GerarTarefasPecaDialog";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { PecaModal } from "@/features/os/pecas/PecaModal";
import { RoteiroIAModal } from "@/features/os/roteiros/RoteiroIAModal";
import { getSavedRoteiros, saveRoteiros } from "@/features/os/roteiros/roteiroAgent";
import { usePecasPageData, useTogglePublishedPecaMutation, useTarefas } from "@/hooks/next-os/useNextOS";

// Colunas do board editorial seguindo a nomenclatura padronizada da EAP
const COLUMNS = [
  { key: "briefing", label: "Briefing" },
  { key: "roteiro", label: "Roteiro" },
  { key: "producao", label: "Produção" },
  { key: "revisao", label: "Revisão" },
  { key: "aprovacao", label: "Aprovação" },
  { key: "concluida", label: "Concluída" },
  { key: "publicado", label: "Publicado" },
  { key: "cancelado", label: "Cancelado" },
];

export default function OSPecas() {
  const [selectedPeca, setSelectedPeca] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [roteiroModalOpen, setRoteiroModalOpen] = useState(false);
  const [selectedPecaForRoteiro, setSelectedPecaForRoteiro] = useState(null);
  const [tarefasDialog, setTarefasDialog] = useState(null);

  const { pecas, ciclos, clientes, stats, isLoading, isFetching, error, refetchAll, getClienteById, getCicloById } = usePecasPageData();
  const togglePublishedMutation = useTogglePublishedPecaMutation();

  // load tasks to allow linking pieces to tasks
  const tarefasQuery = useTarefas();
  const tarefas = tarefasQuery.data || [];

  const grouped = useMemo(() => {
    const map = Object.fromEntries(COLUMNS.map((col) => [col.key, []]));
    for (const peca of pecas) {
      const key = COLUMNS.some((col) => col.key === peca.status_da_peca) ? peca.status_da_peca : "briefing";
      map[key].push(peca);
    }
    return map;
  }, [pecas]);

  const handleCreate = () => { setSelectedPeca(null); setModalOpen(true); };
  const handleEdit = (peca) => { setSelectedPeca(peca); setModalOpen(true); };
  const handleModalChange = (open) => { setModalOpen(open); if (!open) setSelectedPeca(null); };
  const handleTogglePublished = async (peca) => { await togglePublishedMutation.mutateAsync(peca); };
  const handleOpenRoteiro = (peca) => {
    // Se houver roteiro salvo no backend mas não no localStorage, sincronize
    if (peca.roteiros_ia && !getSavedRoteiros(peca.id)) {
      try {
        const data = JSON.parse(peca.roteiros_ia);
        saveRoteiros(peca.id, data);
      } catch (e) {
        console.error("Erro ao sincronizar roteiro da peça", e);
      }
    }
    setSelectedPecaForRoteiro(peca);
    setRoteiroModalOpen(true);
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">Peças de conteúdo</h1>
          <p className="text-sm text-muted-foreground">Board editorial por ciclo e status</p>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => void refetchAll()} disabled={isFetching}
            className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground transition-colors hover:opacity-80">
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </button>
          <button type="button" onClick={handleCreate}
            className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90">
            <Plus className="h-4 w-4" /> Nova peça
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
            <p className="mb-1 text-xs text-muted-foreground">{card.label}</p>
            <p className="text-2xl font-black text-foreground">{card.value}</p>
          </div>
        ))}
      </div>

      {isLoading ? <LoadingBlock /> : error ? (
        <ErrorBlock message="Não foi possível carregar as peças." onRetry={() => void refetchAll()} />
      ) : pecas.length === 0 ? <EmptyBlock message="Nenhuma peça cadastrada ainda." /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((column) => (
            <div key={column.key} className="rounded-2xl border border-border bg-card p-4">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-bold text-foreground">{column.label}</h2>
                <span className="text-xs text-muted-foreground">{grouped[column.key]?.length || 0}</span>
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
                          <p className="text-sm font-semibold text-foreground">{peca.nome_peca}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{cliente?.nome || "Sem cliente"}</p>
                          <p className="text-xs text-muted-foreground">{ciclo?.nome_ciclo || "Sem ciclo"}</p>
                        </div>
                        <button type="button" onClick={() => handleEdit(peca)}
                          className="text-xs text-foreground/40 hover:text-foreground">
                          Editar
                        </button>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-foreground/40">
                        <span>{peca.tipo_de_peca || "—"}</span>
                        <span>{peca.canal || "—"}</span>
                        {peca.responsavel ? <span>{peca.responsavel}</span> : null}
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        {/* Botão de publicação aparece apenas para peças a partir do status Revisão */}
                        {(["revisao", "aprovacao", "concluida", "publicado"].includes(peca.status_da_peca)) && (
                          <button type="button" onClick={() => void handleTogglePublished(peca)} disabled={isToggling}
                            className={`rounded-lg border px-2 py-1 text-xs ${
                              peca.publicado
                                ? "border-green-500/20 bg-green-500/10 text-green-400"
                                : "border-border text-foreground hover:border-foreground/30"
                            }`}>
                            {isToggling ? "Atualizando..." : peca.publicado ? "Publicado" : "Marcar publicado"}
                          </button>
                        )}
                        {peca.prazo ? <span className="text-xs text-muted-foreground">{peca.prazo}</span> : null}
                      </div>
                      {/* Botão gerar tarefas */}
                      <div className="mt-2 pt-2 border-t border-border/50">
                        <button
                          type="button"
                          onClick={() => setTarefasDialog({ peca, ciclo, cliente })}
                          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border px-2 py-1.5 text-xs font-semibold text-muted-foreground hover:border-next-cyan/30 hover:bg-next-cyan/5 hover:text-next-cyan transition-colors"
                        >
                          <ListChecks className="h-3 w-3" />
                          Gerar tarefas da peça
                        </button>
                      </div>
                      {/* Exibe botão de roteiros apenas na etapa de Roteiro ou quando já houver roteiro salvo */}
                      {(peca.status_da_peca === "roteiro" || getSavedRoteiros(peca.id) || peca.roteiros_ia) && (
                        <div className="mt-2 pt-2 border-t border-border/50">
                          <button
                            type="button"
                            onClick={() => handleOpenRoteiro(peca)}
                            className={`flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                              getSavedRoteiros(peca.id) || peca.roteiros_ia
                                ? "border border-next-pink/30 bg-next-pink/10 text-next-pink"
                                : "border border-border text-muted-foreground hover:border-next-pink/30 hover:bg-next-pink/5 hover:text-next-pink"
                            }`}
                          >
                            <Sparkles className="h-3 w-3" />
                            {(getSavedRoteiros(peca.id) || peca.roteiros_ia) ? "Ver Roteiro IA" : "Gerar Roteiro IA"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <PecaModal
        open={modalOpen}
        onOpenChange={handleModalChange}
        peca={selectedPeca}
        ciclos={ciclos}
        clientes={clientes}
        tarefas={tarefas}
      />

      {tarefasDialog && (
        <GerarTarefasPecaDialog
          peca={tarefasDialog.peca}
          ciclo={tarefasDialog.ciclo}
          cliente={tarefasDialog.cliente}
          onClose={() => setTarefasDialog(null)}
          onSuccess={() => { setTarefasDialog(null); void refetchAll(); }}
        />
      )}

      <RoteiroIAModal
        open={roteiroModalOpen}
        onOpenChange={(open) => { setRoteiroModalOpen(open); if (!open) setSelectedPecaForRoteiro(null); }}
        peca={selectedPecaForRoteiro}
        clienteNome={selectedPecaForRoteiro ? (getClienteById(selectedPecaForRoteiro.cliente_id || getCicloById(selectedPecaForRoteiro.ciclo_mensal_id)?.cliente_id)?.nome || "") : ""}
        cicloNome={selectedPecaForRoteiro ? (getCicloById(selectedPecaForRoteiro.ciclo_mensal_id)?.nome_ciclo || "") : ""}
      />
    </div>
  );
}